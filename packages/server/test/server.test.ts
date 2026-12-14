import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { readEnv } from "../src/env.ts";
import { memoryStore, processUpload, slugify } from "../src/media.ts";
import { isReadable, isWritable } from "../src/paths.ts";
import { ConflictError, localRepo, type Repo } from "../src/repo.ts";
import { sealer } from "../src/session.ts";

const seed = fileURLToPath(new URL("../../../examples/site/", import.meta.url));
const author = { username: "t", name: "Test User", email: "t@example.org" };

let dir: string;
let repo: Repo;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "gridcms-"));
  repo = await localRepo(join(dir, "repo"), seed);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("paths", () => {
  it("only allows content files and the manifest to be written", () => {
    expect(isWritable("content/news/en/el-nino.md")).toBe(true);
    expect(isWritable("media.json")).toBe(true);
    for (const path of [
      "gridcms.config.ts",
      "templates/layout.tsx",
      "content/news/en/../../x.md",
      "content/news/EN/x.md",
      ".gitlab-ci.yml",
      "content/news/en/x.md.js",
    ]) {
      expect(isWritable(path), path).toBe(false);
    }
    expect(isReadable("public/site.css")).toBe(true);
    expect(isReadable("public/../gridcms.config.ts")).toBe(false);
  });
});

describe("local repo", () => {
  it("commits with the user as author and detects stale writes", async () => {
    const file = await repo.read("content/pages/en/about.md");
    const base = file?.commit?.id ?? "";
    const info = await repo.commit({
      message: "content: edit",
      author,
      actions: [
        {
          action: "update",
          path: "content/pages/en/about.md",
          content: "---\ntitle: A\n---\n",
          lastCommitId: base,
        },
      ],
    });
    expect(info.author).toBe("Test User");
    const stale = repo.commit({
      message: "content: stale",
      author,
      actions: [
        {
          action: "update",
          path: "content/pages/en/about.md",
          content: "x",
          lastCommitId: base,
        },
      ],
    });
    await expect(stale).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses to create a file that exists", async () => {
    await expect(
      repo.commit({
        message: "content: dup",
        author,
        actions: [
          { action: "create", path: "content/pages/fr/about.md", content: "x" },
        ],
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("lists files with their last commit", async () => {
    const files = await repo.files("content");
    const about = files.find(
      (file) => file.path === "content/pages/en/about.md",
    );
    expect(about?.commit?.message).toBe("content: edit");
  });
});

describe("media", () => {
  it("makes a web master without metadata, plus variants", async () => {
    const store = memoryStore();
    const data = await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: "#336699" },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: "x" } } })
      .toBuffer();
    const entry = await processUpload(
      store,
      { name: "Élan Photo.JPG", type: "image/jpeg", data },
      "t",
    );
    expect(entry.id).toMatch(/^[0-9a-f]{12}-elan-photo$/);
    expect(entry.width).toBe(2560);
    expect(entry.variants.map((variant) => variant.width)).toEqual([
      480, 960, 1600,
    ]);
    const master = store.objects.get(`${entry.id}.webp`);
    const meta = await sharp(master?.body).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
  });

  it("slugifies names", () => {
    expect(slugify("Carte d'été 2025 (final).PDF")).toBe(
      "carte-d-ete-2025-final",
    );
  });
});

describe("http", () => {
  const env = readEnv({
    GRIDCMS_MODE: "mock",
    PUBLIC_URL: "http://localhost:8787",
  });

  const loginCookie = async (
    app: ReturnType<typeof createApp>,
    username: string,
  ) => {
    const start = await app.request("/auth/login");
    const stateCookie = start.headers.get("set-cookie")?.split(";")[0] ?? "";
    const state = new URL(
      start.headers.get("location") ?? "",
      "http://x",
    ).searchParams.get("state");
    const callback = await app.request(
      `/auth/callback?code=${username}&state=${state}`,
      {
        headers: { cookie: stateCookie },
      },
    );
    return {
      location: callback.headers.get("location"),
      cookie:
        callback.headers
          .getSetCookie()
          .find((cookie) => cookie.startsWith("gridcms_session="))
          ?.split(";")[0] ?? "",
      raw: callback.headers.getSetCookie().join("\n"),
    };
  };

  it("guards the API: session, group, state and write header", async () => {
    const app = createApp({
      env,
      repo,
      store: memoryStore(),
      sealer: await sealer("s"),
    });
    expect((await app.request("/api/me")).status).toBe(401);

    const outsider = await loginCookie(app, "outsider");
    expect(outsider.location).toBe("/login?error=forbidden");

    const forged = await app.request(
      "/auth/callback?code=amartin&state=forged",
    );
    expect(forged.headers.get("location")).toBe("/login?error=state");

    const alice = await loginCookie(app, "amartin");
    expect(alice.raw).toMatch(/HttpOnly/);
    expect(alice.raw).toMatch(/SameSite=Strict/);
    const me = await app.request("/api/me", {
      headers: { cookie: alice.cookie },
    });
    expect(((await me.json()) as { user: { name: string } }).user.name).toBe(
      "Alice Martin",
    );

    const noHeader = await app.request("/api/commit", {
      method: "POST",
      headers: { cookie: alice.cookie, "content-type": "application/json" },
      body: "{}",
    });
    expect(noHeader.status).toBe(403);

    const config = await app.request("/api/commit", {
      method: "POST",
      headers: {
        cookie: alice.cookie,
        "content-type": "application/json",
        "x-gridcms": "1",
      },
      body: JSON.stringify({
        message: "x",
        actions: [
          { action: "create", path: "templates/evil.tsx", content: "x" },
        ],
      }),
    });
    expect(config.status).toBe(403);

    const tampered = await app.request("/api/me", {
      headers: { cookie: `${alice.cookie.slice(0, -4)}AAAA` },
    });
    expect(tampered.status).toBe(401);
  });

  it("returns 409 on a stale commit", async () => {
    const app = createApp({
      env,
      repo,
      store: memoryStore(),
      sealer: await sealer("s"),
    });
    const { cookie } = await loginCookie(app, "lchen");
    const headers = {
      cookie,
      "content-type": "application/json",
      "x-gridcms": "1",
    };
    const response = await app.request("/api/commit", {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: "content: stale",
        actions: [
          {
            action: "update",
            path: "content/pages/en/about.md",
            content: "x",
            lastCommitId: "0000000",
          },
        ],
      }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "conflict",
      paths: ["content/pages/en/about.md"],
    });
  });
});

describe("commit validation", () => {
  const env = readEnv({
    GRIDCMS_MODE: "mock",
    PUBLIC_URL: "http://localhost:8787",
  });

  it("rejects updates without a base commit or without content, before touching files", async () => {
    const app = createApp({
      env,
      repo,
      store: memoryStore(),
      sealer: await sealer("s"),
    });
    const start = await app.request("/auth/login");
    const stateCookie = start.headers.get("set-cookie")?.split(";")[0] ?? "";
    const state = new URL(
      start.headers.get("location") ?? "",
      "http://x",
    ).searchParams.get("state");
    const callback = await app.request(
      `/auth/callback?code=amartin&state=${state}`,
      {
        headers: { cookie: stateCookie },
      },
    );
    const cookie =
      callback.headers
        .getSetCookie()
        .find((value) => value.startsWith("gridcms_session="))
        ?.split(";")[0] ?? "";
    const post = (actions: unknown[]) =>
      app.request("/api/commit", {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/json",
          "x-gridcms": "1",
        },
        body: JSON.stringify({ message: "x", actions }),
      });
    const before = (await repo.read("content/pages/fr/about.md"))?.content;

    const noBase = await post([
      { action: "update", path: "content/pages/fr/about.md", content: "x" },
    ]);
    expect(noBase.status).toBe(400);

    const base = (await repo.read("content/pages/fr/about.md"))?.commit?.id;
    const noContent = await post([
      {
        action: "update",
        path: "content/pages/fr/about.md",
        content: "changed",
        lastCommitId: base,
      },
      {
        action: "update",
        path: "content/pages/en/about.md",
        lastCommitId: base,
      },
    ]);
    expect(noContent.status).toBe(400);
    expect((await repo.read("content/pages/fr/about.md"))?.content).toBe(
      before,
    );
  });
});

describe("stories", () => {
  const env = readEnv({
    GRIDCMS_MODE: "mock",
    PUBLIC_URL: "http://localhost:8787",
  });

  it("allows story documents and data, nothing else under stories/", () => {
    expect(isWritable("stories/el-nino/story.json")).toBe(true);
    expect(isWritable("stories/el-nino/views.json")).toBe(true);
    expect(isWritable("stories/el-nino/data/nino-3.4.json")).toBe(true);
    for (const path of [
      "stories/el-nino/index.html",
      "stories/el-nino/data/x.js",
      "stories/el-nino/data/../story.json",
      "stories/El-Nino/story.json",
      "stories/el-nino/posters/a.webp",
    ]) {
      expect(isWritable(path), path).toBe(false);
    }
  });

  it("validates story JSON before committing", async () => {
    const app = createApp({
      env,
      repo,
      store: memoryStore(),
      sealer: await sealer("s"),
    });
    const start = await app.request("/auth/login");
    const stateCookie = start.headers.get("set-cookie")?.split(";")[0] ?? "";
    const state = new URL(
      start.headers.get("location") ?? "",
      "http://x",
    ).searchParams.get("state");
    const callback = await app.request(
      `/auth/callback?code=amartin&state=${state}`,
      {
        headers: { cookie: stateCookie },
      },
    );
    const cookie =
      callback.headers
        .getSetCookie()
        .find((value) => value.startsWith("gridcms_session="))
        ?.split(";")[0] ?? "";
    const post = (actions: unknown[]) =>
      app.request("/api/commit", {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/json",
          "x-gridcms": "1",
        },
        body: JSON.stringify({ message: "story", actions }),
      });
    const base = await repo.read("stories/2026-11-planet/story.json");
    const story = JSON.parse(base?.content ?? "{}") as {
      scenes: { layout: string }[];
    };
    const update = (content: string) => [
      {
        action: "update",
        path: "stories/2026-11-planet/story.json",
        content,
        lastCommitId: base?.commit?.id,
      },
    ];

    const notJson = await post(update("{ nope"));
    expect(notJson.status).toBe(400);
    expect(await notJson.text()).toMatch(/invalid JSON/);

    story.scenes[1]!.layout = "sideways";
    const badLayout = await post(update(JSON.stringify(story)));
    expect(badLayout.status).toBe(400);
    expect(await badLayout.text()).toMatch(/layout is invalid/);

    const huge = await post([
      {
        action: "create",
        path: "stories/2026-11-planet/data/huge.json",
        content: `"${"x".repeat(2 * 1024 * 1024)}"`,
      },
    ]);
    expect(huge.status).toBe(400);

    story.scenes[1]!.layout = "right";
    const good = await post(update(JSON.stringify(story, null, 2)));
    expect(good.status).toBe(200);
  });
});

describe("site settings", () => {
  it("only allows a home page key", () => {
    expect(isWritable("content/site.json")).toBe(true);
    expect(isWritable("content/other.json")).toBe(false);
  });
});

describe("GitHub worker", () => {
  it("requires the Rust backend and accepts only its session", async () => {
    expect(() => readEnv({ GRIDCMS_MODE: "github" })).toThrow(/Rust/);
    const env = readEnv({
      GRIDCMS_MODE: "github",
      GRIDCMS_WORKER: "1",
      SESSION_SECRET: "test-worker",
      PUBLIC_URL: "https://cms.example.org",
    });
    const codec = await sealer(env.sessionSecret);
    const app = createApp({ env, repo, store: memoryStore(), sealer: codec });
    for (const path of [
      "/mock-gitlab/authorize",
      "/auth/login",
      "/auth/callback?code=amartin",
    ]) {
      expect((await app.request(path)).status).toBe(404);
    }
    const me = await app.request("/api/me");
    expect(me.status).toBe(401);
    expect(await me.json()).toEqual({
      error: "unauthenticated",
      mode: "github",
    });
    const payload = { user: author, exp: Date.now() + 60000 };
    for (const token of [
      await (await sealer("old-mock")).seal(payload),
      await codec.seal({ ...payload, exp: Date.now() - 1000 }),
    ]) {
      expect(
        (
          await app.request("/api/me", {
            headers: { cookie: "gridcms_session=" + token },
          })
        ).status,
      ).toBe(401);
    }
    const cookie = "gridcms_session=" + (await codec.seal(payload));
    expect((await app.request("/api/me", { headers: { cookie } })).status).toBe(
      200,
    );
    expect(
      (
        await app.request("/api/commit", {
          method: "POST",
          headers: { cookie },
        })
      ).status,
    ).toBe(403);
    const logout = await app.request("/auth/logout", {
      method: "POST",
      headers: { cookie, "X-GridCMS": "1" },
    });
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
