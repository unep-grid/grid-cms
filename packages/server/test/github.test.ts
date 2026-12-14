import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { siteBuilder } from "../src/builder.ts";
import {
  GitHubError,
  githubRepo,
  websiteClient,
  websiteConfig,
} from "../src/github.ts";
import { ConflictError, type CommitRequest } from "../src/repo.ts";

const dir = resolve(import.meta.dirname, "../../../examples/site");
const author = { name: "Jane", username: "jane", email: "jane@example.org" };
const path = "content/news/en/news.md";
const request: CommitRequest = {
  message: "Publish",
  author,
  actions: [
    { action: "update", path, content: "Updated", lastCommitId: "base" },
    { action: "create", path: "content/news/fr/news.md", content: "Nouvelle" },
    { action: "delete", path: "content/news/en/old.md", lastCommitId: "base" },
  ],
};
const tree = [path, "content/news/en/old.md", "gridcms.config.ts"].map(
  (path, i) => ({ path, type: "blob", mode: "100644", sha: "blob" + i }),
);
function fake(race?: "same" | "other" | "policy") {
  let head = "first";
  const commits: unknown[] = [];
  const send = vi.fn(async (url: string, method?: string, body?: unknown) => {
    if (url === "/git/ref/heads/main") {
      return { object: { sha: head } };
    }
    if (url === "/git/commits/" + head) {
      return { tree: { sha: "tree-" + head } };
    }
    if (url === "/git/trees/tree-" + head + "?recursive=1") {
      return { tree, truncated: false };
    }
    if (url === "/git/blobs/blob0") {
      return {
        encoding: "base64",
        content: Buffer.from("News").toString("base64"),
      };
    }
    if (url.startsWith("/commits?sha=" + head + "&")) {
      const changed =
        race === "same" &&
        head === "second" &&
        url.includes(encodeURIComponent(path));
      return [
        {
          sha: changed ? "second" : "base",
          commit: { author, message: "Old" },
        },
      ];
    }
    if (url === "/git/trees" && method === "POST") {
      return { sha: "updated" };
    }
    if (url === "/git/commits" && method === "POST") {
      commits.push(body);
      return { sha: "new", message: "Publish", author };
    }
    if (url === "/git/refs/heads/main" && method === "PATCH") {
      if (race && head === "first") {
        if (race !== "policy") {
          head = "second";
        }
        throw new GitHubError(422);
      }
      return {};
    }
    throw new Error("Unexpected " + url);
  });
  const repo = githubRepo(
    "main",
    dir,
    send as Parameters<typeof githubRepo>[2],
  );
  return { repo, send, commits };
}

const temp: string[] = [];
async function temporary() {
  const folder = await mkdtemp(join(tmpdir(), "gridcms-site-"));
  temp.push(folder);
  return folder;
}
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const folder of temp.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

describe("GitHub website", () => {
  it("never silently falls back when the remote is configured", () => {
    expect(websiteConfig({})).toBeUndefined();
    expect(() => websiteConfig({ GITHUB_SITE_CLIENT_ID: "writer" })).toThrow();
    expect(
      websiteConfig({
        GRIDCMS_MODE: "github",
        GITHUB_ORG: "unep-grid",
        GITHUB_SITE_REPOSITORY: "unep-grid/grid-website",
        GITHUB_SITE_CLIENT_ID: "writer",
        GITHUB_SITE_KEY_FILE: "/run/grid-website/app.pem",
      }),
    ).toMatchObject({ clientId: "writer", branch: "main" });
    expect(() =>
      websiteConfig({ GITHUB_SITE_REPOSITORY: "unep-grid/grid-website" }),
    ).toThrow();
    expect(() =>
      websiteConfig({
        GRIDCMS_MODE: "mock",
        GITHUB_SITE_REPOSITORY: "unep-grid/grid-website",
      }),
    ).toThrow();
  });
  it("signs an installation request scoped to the website and reuses the short-lived token", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const keyFile = join(await temporary(), "key.pem");
    await writeFile(
      keyFile,
      privateKey.export({ type: "pkcs8", format: "pem" }),
      { mode: 0o600 },
    );
    const send = vi.fn(async (url: string, init: RequestInit) => {
      const header = new Headers(init.headers).get("Authorization")!;
      if (url.endsWith("/installation")) {
        const [a, b, c] = header.slice(7).split(".");
        expect(
          verify(
            "RSA-SHA256",
            Buffer.from(a + "." + b),
            publicKey,
            Buffer.from(c!, "base64url"),
          ),
        ).toBe(true);
        return Response.json({ id: 1 });
      }
      if (url.endsWith("/app/installations/1/access_tokens")) {
        expect(JSON.parse(String(init.body))).toEqual({
          repositories: ["grid-website"],
          permissions: { contents: "write" },
        });
        return Response.json({
          token: "test",
          expires_at: new Date(Date.now() + 3600000).toISOString(),
        });
      }
      expect(header).toBe("Bearer test");
      return Response.json({});
    });
    vi.stubGlobal("fetch", send);
    const call = websiteClient({
      clientId: "test",
      repository: "unep-grid/grid-website",
      branch: "main",
      keyFile,
    });
    await Promise.all([call("/first"), call("/second")]);
    expect(send).toHaveBeenCalledTimes(4);
  });
  it("reads pinned file revisions and excludes executable template sources", async () => {
    const { repo } = fake();
    expect(await repo.read(path)).toMatchObject({
      content: "News",
      commit: { id: "base" },
    });
    expect(await repo.read("gridcms.config.ts")).toBeUndefined();
    expect(await repo.read("media.json")).toBeUndefined();
  });
  it("updates translations and deletions atomically and retries only unrelated pushes", async () => {
    const { repo, send, commits } = fake("other");
    expect((await repo.commit(request)).id).toBe("new");
    expect(commits).toEqual(
      ["first", "second"].map((parent) => ({
        parents: [parent],
        author: { name: author.name, email: author.email },
        tree: "updated",
        message: "Publish",
      })),
    );
    expect(send).toHaveBeenCalledWith("/git/trees", "POST", {
      base_tree: "tree-second",
      tree: [
        { path, type: "blob", mode: "100644", content: "Updated" },
        {
          path: "content/news/fr/news.md",
          type: "blob",
          mode: "100644",
          content: "Nouvelle",
        },
        {
          path: "content/news/en/old.md",
          type: "blob",
          mode: "100644",
          sha: null,
        },
      ],
    });
    expect(send).toHaveBeenCalledWith("/git/refs/heads/main", "PATCH", {
      sha: "new",
      force: false,
    });
  });
  it("rejects stale files and duplicate creates before moving the branch", async () => {
    const { repo, commits } = fake("same");
    await expect(repo.commit(request)).rejects.toMatchObject({ paths: [path] });
    await expect(
      repo.commit({
        ...request,
        actions: [{ action: "create", path, content: "bad" }],
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(commits).toHaveLength(1);
    await expect(fake("policy").repo.commit(request)).rejects.toBeInstanceOf(
      GitHubError,
    );
  });
  it("builds published assets from one revision and keeps the live site on a failed refresh", async () => {
    const root = await temporary();
    const { memorySource } = await import("@fxi/gridstatic");
    const files: Record<string, string> = {};
    for (const file of [
      "content/site.json",
      "content/pages/en/2026-11-planet.md",
      "content/pages/fr/2026-11-planet.md",
      "stories/2026-11-planet/story.json",
      "stories/2026-11-planet/views.json",
    ]) {
      files[file] = await readFile(join(dir, file), "utf8");
    }
    files["stories/2026-11-planet/data/remote.json"] = "[123]";
    files["stories/unpublished/story.json"] = "{}";
    let fail = true;
    const builder = siteBuilder({
      workdir: async () => dir,
      head: async () => {
        if (fail) {
          throw new Error("offline");
        }
        return "pinned";
      },
      source: async (sha) => {
        expect(sha).toBe("pinned");
        return memorySource(files);
      },
      outDir: root,
    });
    await builder.trigger();
    expect(builder.status().state).toBe("failed");
    fail = false;
    await builder.trigger();
    expect(builder.status()).toMatchObject({ state: "live", commit: "pinned" });
    await expect(
      readFile(join(root, "stories/unpublished/story.json")),
    ).rejects.toThrow();
    fail = true;
    await builder.trigger();
    expect(
      await readFile(
        join(root, "stories/2026-11-planet/data/remote.json"),
        "utf8",
      ),
    ).toBe("[123]");
  });
});
