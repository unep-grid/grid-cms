import type { Env } from "./env.ts";
import {
  ConflictError,
  type CommitInfo,
  type Repo,
  type RepoFile,
} from "./repo.ts";
import type { User } from "./session.ts";

/**
 * GitLab backend: the server commits with a project access token limited to
 * the site repo; the logged-in user is recorded as the commit author.
 * Not exercised by the demo yet (needs a real instance).
 */
export function gitlabRepo(config: Env["gitlab"]): Repo {
  const api = `${config.url}/api/v4/projects/${encodeURIComponent(config.projectId)}`;
  const headers = { "PRIVATE-TOKEN": config.projectToken };

  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await fetch(`${api}${path}`, {
      ...init,
      headers: {
        ...headers,
        "content-type": "application/json",
        ...init.headers,
      },
    });
    if (!response.ok) {
      const text = await response.text();
      const error = new Error(
        `GitLab ${response.status}: ${text.slice(0, 300)}`,
      );
      Object.assign(error, { status: response.status, body: text });
      throw error;
    }
    return (await response.json()) as T;
  };

  const toInfo = (commit: {
    id: string;
    committed_date: string;
    author_name: string;
    title: string;
  }): CommitInfo => ({
    id: commit.id,
    date: commit.committed_date,
    author: commit.author_name,
    message: commit.title,
  });

  const read = async (path: string): Promise<RepoFile | undefined> => {
    try {
      const file = await call<{ content: string; last_commit_id: string }>(
        `/repository/files/${encodeURIComponent(path)}?ref=${config.branch}`,
      );
      const commit = await call<Parameters<typeof toInfo>[0]>(
        `/repository/commits/${file.last_commit_id}`,
      );
      return {
        path,
        content: Buffer.from(file.content, "base64").toString("utf8"),
        commit: toInfo(commit),
      };
    } catch (error) {
      if ((error as { status?: number }).status === 404) {
        return undefined;
      }
      throw error;
    }
  };

  return {
    async head() {
      const branch = await call<{ commit: { id: string } }>(
        `/repository/branches/${config.branch}`,
      );
      return branch.commit.id;
    },

    async files(dir) {
      const paths: string[] = [];
      for (let page = 1; ; page += 1) {
        const items = await call<{ path: string; type: string }[]>(
          `/repository/tree?path=${encodeURIComponent(dir)}&recursive=true&per_page=100&page=${page}&ref=${config.branch}`,
        );
        paths.push(
          ...items
            .filter((item) => item.type === "blob")
            .map((item) => item.path),
        );
        if (items.length < 100) {
          break;
        }
      }
      const files = await Promise.all(paths.map(read));
      return files.filter((file): file is RepoFile => file !== undefined);
    },

    read,

    async commit({ message, author, actions }) {
      try {
        const commit = await call<Parameters<typeof toInfo>[0]>(
          "/repository/commits",
          {
            method: "POST",
            body: JSON.stringify({
              branch: config.branch,
              commit_message: message,
              author_name: author.name,
              author_email: author.email,
              actions: actions.map((action) => ({
                action: action.action,
                file_path: action.path,
                ...("content" in action ? { content: action.content } : {}),
                ...("lastCommitId" in action
                  ? { last_commit_id: action.lastCommitId }
                  : {}),
              })),
            }),
          },
        );
        return toInfo(commit);
      } catch (error) {
        const body = String((error as { body?: string }).body ?? "");
        if (/changed|already exists/i.test(body)) {
          throw new ConflictError(actions.map((action) => action.path));
        }
        throw error;
      }
    },

    async history(path, limit = 20) {
      const commits = await call<Parameters<typeof toInfo>[0][]>(
        `/repository/commits?path=${encodeURIComponent(path)}&per_page=${limit}&ref_name=${config.branch}`,
      );
      return commits.map(toInfo);
    },

    async workdir() {
      throw new Error("In gitlab mode, CI builds the site");
    },
  };
}

interface GitLabUser {
  id: number;
  username: string;
  name: string;
  email?: string;
  public_email?: string;
  avatar_url?: string;
}

/** Exchanges an OAuth code and checks group membership. */
export async function gitlabLogin(
  config: Env["gitlab"],
  code: string,
  redirectUri: string,
): Promise<User | undefined> {
  const token = await fetch(`${config.url}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });
  if (!token.ok) {
    throw new Error(`GitLab token exchange failed: ${token.status}`);
  }
  const { access_token: accessToken } = (await token.json()) as {
    access_token: string;
  };
  const auth = { Authorization: `Bearer ${accessToken}` };
  const me = (await (
    await fetch(`${config.url}/api/v4/user`, { headers: auth })
  ).json()) as GitLabUser;
  // The user token only has read_user: membership is checked with it,
  // then dropped. The server never keeps user tokens.
  const member = await fetch(
    `${config.url}/api/v4/groups/${encodeURIComponent(config.editorGroup)}/members/all/${me.id}`,
    { headers: { "PRIVATE-TOKEN": config.projectToken } },
  );
  if (!member.ok) {
    return undefined;
  }
  return {
    username: me.username,
    name: me.name,
    email: me.public_email || me.email || `${me.username}@users.noreply`,
    avatarUrl: me.avatar_url,
  };
}
