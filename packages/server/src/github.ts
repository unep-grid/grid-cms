import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ContentSource } from "@fxi/gridstatic";
import { isReadable, isWritable } from "./paths.ts";
import { ConflictError, type CommitInfo, type Repo } from "./repo.ts";

export interface Website {
  repository: string;
  branch: string;
  clientId: string;
  keyFile: string;
}

export function websiteConfig(env: NodeJS.ProcessEnv): Website | undefined {
  const repository = env.GITHUB_SITE_REPOSITORY;
  const branch = env.GITHUB_SITE_BRANCH ?? "main";
  const clientId = env.GITHUB_SITE_CLIENT_ID;
  const keyFile = env.GITHUB_SITE_KEY_FILE;
  if (
    [repository, keyFile, clientId, env.GITHUB_SITE_BRANCH].every(
      (value) => value === undefined,
    )
  ) {
    return undefined;
  }
  if (
    env.GRIDCMS_MODE !== "github" ||
    !repository ||
    !/^[\w-]+\/[\w-]+$/.test(repository) ||
    repository.split("/")[0] !== env.GITHUB_ORG ||
    !/^[\w-]+$/.test(branch) ||
    !clientId ||
    !keyFile
  ) {
    throw new Error(
      "Expected GitHub mode, an organization site repository, branch, client ID and mounted GitHub App key",
    );
  }
  return { repository, branch, clientId, keyFile };
}

export class GitHubError extends Error {
  constructor(readonly status: number) {
    super(`GitHub website request failed (HTTP ${status})`);
  }
}

type Request = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

// Login uses a user token. Repository writes use a separate, short-lived
// installation token restricted to the configured website repository.
export function websiteClient(config: Website): Request {
  const key = createPrivateKey(readFileSync(config.keyFile));
  const base = "/repos/" + config.repository;
  const request = async <T>(
    token: string,
    path: string,
    method = "GET",
    body?: unknown,
  ): Promise<T> => {
    const response = await fetch("https://api.github.com" + path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "gridcms",
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      throw new GitHubError(response.status);
    }
    return (await response.json()) as T;
  };
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const issue = async () => {
    const now = Math.floor(Date.now() / 1000);
    const claims =
      encode({ alg: "RS256", typ: "JWT" }) +
      "." +
      encode({ iss: config.clientId, iat: now - 60, exp: now + 540 });
    const jwt =
      claims +
      "." +
      sign("RSA-SHA256", Buffer.from(claims), key).toString("base64url");
    const { id } = await request<{ id: number }>(jwt, base + "/installation");
    return request<{ token: string; expires_at: string }>(
      jwt,
      `/app/installations/${id}/access_tokens`,
      "POST",
      {
        repositories: [config.repository.split("/")[1]],
        permissions: { contents: "write" },
      },
    );
  };
  let current: Awaited<ReturnType<typeof issue>> | undefined;
  let pending: ReturnType<typeof issue> | undefined;
  return async <T>(path: string, method?: string, body?: unknown) => {
    if (!current || Date.parse(current.expires_at) < Date.now() + 60_000) {
      pending ??= issue().finally(() => {
        pending = undefined;
      });
      current = await pending;
    }
    try {
      return await request<T>(current.token, base + path, method, body);
    } catch (error) {
      if (error instanceof GitHubError && error.status === 401) {
        current = undefined;
      }
      throw error;
    }
  };
}

interface Commit {
  sha: string;
  commit: { author: { name: string; date: string }; message: string };
}
const info = ({ sha, commit }: Commit): CommitInfo => ({
  id: sha,
  date: commit.author.date,
  author: commit.author.name,
  message: commit.message.split("\n")[0] ?? "",
});

interface Tree {
  truncated: boolean;
  tree: { type: string; mode: string; path: string; sha: string }[];
}

export interface WebsiteRepo extends Repo {
  source(sha: string): Promise<ContentSource>;
}

/** Immutable reads and optimistic multi-file commits. Never check out or
 * execute code supplied by the content repository in the running worker. */
export function githubRepo(
  branch: string,
  design: string,
  call: Request,
): WebsiteRepo {
  const ref = "heads/" + branch;
  const head = async () =>
    (await call<{ object: { sha: string } }>(`/git/ref/${ref}`)).object.sha;
  const history = async (path: string, limit = 20, at = branch) =>
    (
      await call<Commit[]>(
        `/commits?sha=${at}&path=${encodeURIComponent(path)}&per_page=${limit}`,
      )
    ).map(info);

  async function snapshot(at: string) {
    const { tree } = await call<{ tree: { sha: string } }>(
      `/git/commits/${at}`,
    );
    const data = await call<Tree>(`/git/trees/${tree.sha}?recursive=1`);
    if (data.truncated) {
      throw new Error("Incomplete GitHub tree");
    }
    const files = new Map<string, string>();
    for (const file of data.tree) {
      if (file.type === "blob" && isReadable(file.path)) {
        if (file.mode !== "100644" && file.mode !== "100755") {
          throw new Error("Unsupported website file mode");
        }
        files.set(file.path, file.sha);
      }
    }
    const read = async (path: string) => {
      const sha = files.get(path);
      if (!sha) {
        throw new Error(`Missing website file: ${path}`);
      }
      const blob = await call<{ encoding: string; content: string }>(
        `/git/blobs/${sha}`,
      );
      if (blob.encoding !== "base64") {
        throw new Error("Unexpected GitHub blob encoding");
      }
      return Buffer.from(blob.content, "base64").toString("utf8");
    };
    const file = async (path: string) => {
      const [content, [commit]] = await Promise.all([
        read(path),
        history(path, 1, at),
      ]);
      if (!commit) {
        throw new Error("Missing GitHub file revision");
      }
      return { path, content, commit };
    };
    const list = async (dir: string) =>
      [...files.keys()].filter((path) => path.startsWith(dir + "/")).sort();
    return { base: tree.sha, files, file, list, read };
  }
  return {
    head,
    history,
    workdir: async () => design,
    source: snapshot,
    async read(path) {
      const snap = await snapshot(await head());
      return snap.files.has(path) ? snap.file(path) : undefined;
    },
    async files(dir, revision) {
      const snap = await snapshot(revision ?? (await head()));
      const paths = await snap.list(dir);
      const result = [];
      for (let offset = 0; offset < paths.length; offset += 4) {
        result.push(
          ...(await Promise.all(
            paths.slice(offset, offset + 4).map(snap.file),
          )),
        );
      }
      return result;
    },
    async commit({ message, author, actions }) {
      const paths = actions.map((a) => a.path);
      if (
        !paths.length ||
        paths.some((p) => !isWritable(p)) ||
        new Set(paths).size !== paths.length
      ) {
        throw new Error("Invalid website write");
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const parent = await head();
        const snap = await snapshot(parent);
        const conflicts = [];
        for (const action of actions) {
          const exists = snap.files.has(action.path);
          if (
            action.action === "create"
              ? exists
              : !exists ||
                (await history(action.path, 1, parent))[0]?.id !==
                  action.lastCommitId
          ) {
            conflicts.push(action.path);
          }
        }
        if (conflicts.length) {
          throw new ConflictError(conflicts);
        }
        const tree = await call<{ sha: string }>("/git/trees", "POST", {
          base_tree: snap.base,
          tree: actions.map((a) => ({
            path: a.path,
            type: "blob",
            mode: "100644",
            ...(a.action === "delete" ? { sha: null } : { content: a.content }),
          })),
        });
        const commit = await call<{
          sha: string;
          author: { name: string; date: string };
          message: string;
        }>("/git/commits", "POST", {
          message,
          tree: tree.sha,
          parents: [parent],
          author: { name: author.name, email: author.email },
        });
        try {
          await call(`/git/refs/${ref}`, "PATCH", {
            sha: commit.sha,
            force: false,
          });
          return info({ sha: commit.sha, commit });
        } catch (error) {
          // A concurrent push can touch unrelated files. Retry against its
          // head, checking every file again. Never retry a policy failure.
          if (
            !(error instanceof GitHubError) ||
            ![409, 422].includes(error.status) ||
            (await head()) === parent
          ) {
            throw error;
          }
        }
      }
      throw new ConflictError(paths);
    },
  };
}
