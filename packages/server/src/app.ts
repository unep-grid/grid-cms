import { randomBytes } from "node:crypto";
import { parseStoryDocuments } from "@fxi/story";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import type { Env } from "./env.ts";
import { gitlabLogin } from "./gitlab.ts";
import {
  MAX_UPLOAD_BYTES,
  UploadError,
  processUpload,
  type MediaEntry,
  type Store,
} from "./media.ts";
import {
  MAX_STORY_FILE_BYTES,
  MEDIA_MANIFEST,
  SITE_SETTINGS,
  isReadable,
  isStoryJson,
  isWritable,
  storyDocument,
} from "./paths.ts";
import { ConflictError, type CommitAction, type Repo } from "./repo.ts";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  type Sealer,
  type Session,
  type User,
} from "./session.ts";

/** Mock identities: the first two belong to the editor group. */
export const MOCK_USERS: (User & { editor: boolean })[] = [
  {
    username: "amartin",
    name: "Alice Martin",
    email: "alice.martin@example.org",
    editor: true,
  },
  {
    username: "lchen",
    name: "Léo Chen",
    email: "leo.chen@example.org",
    editor: true,
  },
  {
    username: "outsider",
    name: "Eve Outsider",
    email: "eve@example.org",
    editor: false,
  },
];

const STATE_COOKIE = "gridcms_oauth_state";
export const WRITE_HEADER = "x-gridcms";

type Vars = { Variables: { user: User } };

export interface AppDeps {
  env: Env;
  repo: Repo;
  store: Store;
  sealer: Sealer;
  /** Called after each successful commit (the demo's CI). */
  onCommit?: () => void;
  status?: () => unknown;
}

const clean = (value: string, max: number) =>
  value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, max);

export function createApp(deps: AppDeps) {
  const { env, repo, store, sealer } = deps;
  const app = new Hono<Vars>();
  const cookieBase = {
    httpOnly: true,
    secure: env.secureCookies,
    path: "/",
  } as const;

  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        // The story preview page lives on the site's origin, not ours.
        frameSrc: ["'self'", ...previewOrigin(env)],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
      },
      crossOriginResourcePolicy: false,
    }),
  );

  app.get("/health", (c) => c.json({ ok: true }));

  // ---- Login -------------------------------------------------------------

  if (env.mode !== "github") {
    const redirectUri = `${env.publicUrl}/auth/callback`;

    app.get("/auth/login", (c) => {
      const state = randomBytes(16).toString("hex");
      // Lax: the provider redirects back with a top-level cross-site GET.
      setCookie(c, STATE_COOKIE, state, {
        ...cookieBase,
        sameSite: "Lax",
        maxAge: 600,
      });
      const params = new URLSearchParams({ state, redirect_uri: redirectUri });
      if (env.mode === "mock") {
        return c.redirect(`/mock-gitlab/authorize?${params}`);
      }
      params.set("client_id", env.gitlab.clientId);
      params.set("response_type", "code");
      params.set("scope", "read_user");
      return c.redirect(`${env.gitlab.url}/oauth/authorize?${params}`);
    });

    if (env.mode === "mock") {
      app.get("/mock-gitlab/authorize", (c) => {
        const state = c.req.query("state") ?? "";
        const buttons = MOCK_USERS.map(
          (user) =>
            `<a class="user" href="/auth/callback?code=${user.username}&amp;state=${encodeURIComponent(state)}"><strong>${user.name}</strong><span>@${user.username} · ${user.editor ? "member of editors" : "not in editors group"}</span></a>`,
        ).join("");
        return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mock GitLab – authorize</title>
<style>body{font:15px system-ui;background:#f4f4f5;color:#18181b;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:28px;max-width:380px;width:calc(100% - 32px)}h1{font-size:18px;margin:0 0 4px}p{color:#71717a;margin:0 0 18px}.user{display:block;border:1px solid #e4e4e7;border-radius:8px;padding:10px 12px;margin-top:8px;color:inherit;text-decoration:none}.user:hover{border-color:#fc6d26}.user span{display:block;color:#71717a;font-size:13px}.tag{display:inline-block;background:#fc6d26;color:#fff;border-radius:4px;padding:1px 6px;font-size:12px;margin-bottom:12px}</style>
<main><span class="tag">MOCK GitLab</span><h1>Authorize gridcms</h1><p>Pick an account. In production this is your GitLab login page.</p>${buttons}</main>`);
      });
    }

    app.get("/auth/callback", async (c) => {
      const expected = getCookie(c, STATE_COOKIE);
      deleteCookie(c, STATE_COOKIE, { path: "/" });
      const state = c.req.query("state");
      const code = c.req.query("code");
      if (!expected || !state || state !== expected || !code) {
        return c.redirect("/login?error=state");
      }
      let user: User | undefined;
      if (env.mode === "mock") {
        const found = MOCK_USERS.find(
          (candidate) => candidate.username === code,
        );
        if (found?.editor) {
          user = {
            username: found.username,
            name: found.name,
            email: found.email,
          };
        }
      } else {
        user = await gitlabLogin(env.gitlab, code, redirectUri).catch(
          () => undefined,
        );
      }
      if (!user) {
        return c.redirect("/login?error=forbidden");
      }
      const session: Session = {
        user: {
          ...user,
          name: clean(user.name, 80),
          email: clean(user.email, 120),
        },
        exp: Date.now() + SESSION_TTL_MS,
      };
      setCookie(c, SESSION_COOKIE, await sealer.seal(session), {
        ...cookieBase,
        sameSite: "Strict",
        maxAge: SESSION_TTL_MS / 1000,
      });
      return c.redirect("/");
    });
  }
  app.post("/auth/logout", (c) => {
    if (c.req.header(WRITE_HEADER) !== "1") {
      return c.json({ error: "missing X-GridCMS header" }, 403);
    }
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  // ---- API (session required) -------------------------------------------

  app.use("/api/*", async (c, next) => {
    const session = await sealer.unseal<Session>(getCookie(c, SESSION_COOKIE));
    if (!session || session.exp < Date.now()) {
      return c.json({ error: "unauthenticated", mode: env.mode }, 401);
    }
    // CSRF: a cross-site form cannot set a custom header.
    if (c.req.method !== "GET" && c.req.header(WRITE_HEADER) !== "1") {
      return c.json({ error: "missing X-GridCMS header" }, 403);
    }
    c.set("user", session.user);
    await next();
  });

  app.get("/api/me", (c) =>
    c.json({
      user: c.get("user"),
      mode: env.mode,
      storyLayouts: env.storyLayouts,
    }),
  );

  app.get("/api/files", async (c) => {
    const dir = c.req.query("dir") ?? "content";
    if (!/^(content|stories)(\/[a-z0-9-]+)?$/.test(dir)) {
      return c.json({ error: "dir must be under content/ or stories/" }, 400);
    }
    const head = await repo.head();
    return c.json({ head, files: await repo.files(dir, head) });
  });

  app.get("/api/file", async (c) => {
    const path = c.req.query("path") ?? "";
    if (!isReadable(path)) {
      return c.json({ error: "not readable" }, 403);
    }
    const file = await repo.read(path);
    return file ? c.json(file) : c.json({ error: "not found" }, 404);
  });

  app.get("/api/history", async (c) => {
    const path = c.req.query("path") ?? "";
    if (!isReadable(path)) {
      return c.json({ error: "not readable" }, 403);
    }
    return c.json(await repo.history(path));
  });

  const commit = async (
    c: Context<Vars>,
    message: string,
    actions: CommitAction[],
  ) => {
    try {
      const info = await repo.commit({
        message,
        author: c.get("user"),
        actions,
      });
      deps.onCommit?.();
      return c.json(info);
    } catch (error) {
      if (error instanceof ConflictError) {
        return c.json({ error: "conflict", paths: error.paths }, 409);
      }
      throw error;
    }
  };

  app.post("/api/commit", async (c) => {
    const body = await c.req.json<{
      message?: string;
      actions?: CommitAction[];
    }>();
    const message = clean(body.message ?? "", 200);
    const actions = body.actions ?? [];
    if (!message || actions.length === 0 || actions.length > 20) {
      return c.json({ error: "message and 1-20 actions required" }, 400);
    }
    for (const action of actions) {
      if (
        !["create", "update", "delete"].includes(action.action) ||
        !isWritable(action.path)
      ) {
        return c.json({ error: `not writable: ${action.path}` }, 403);
      }
      if (action.path === MEDIA_MANIFEST) {
        return c.json({ error: "media.json is written by /api/media" }, 403);
      }
      // Validate the full shape before anything touches the repo.
      const raw = action as Partial<{
        content: unknown;
        lastCommitId: unknown;
      }>;
      if (action.action !== "delete" && typeof raw.content !== "string") {
        return c.json(
          { error: `content must be a string: ${action.path}` },
          400,
        );
      }
      // No base commit means no conflict check: never accept that.
      if (
        action.action !== "create" &&
        (typeof raw.lastCommitId !== "string" ||
          !/^[0-9a-f]{7,64}$/.test(raw.lastCommitId))
      ) {
        return c.json({ error: `lastCommitId required: ${action.path}` }, 400);
      }
    }
    if (new Set(actions.map((action) => action.path)).size !== actions.length) {
      return c.json({ error: "each path may appear once" }, 400);
    }
    const invalid =
      validateSettings(actions) ?? (await validateStoryActions(actions));
    if (invalid) {
      return c.json({ error: invalid }, 400);
    }
    return commit(c, message, actions);
  });

  /** `content/site.json`: `{ "home": "<page key>" }`, nothing else. */
  const validateSettings = (actions: CommitAction[]): string | undefined => {
    const action = actions.find(
      (candidate) => candidate.path === SITE_SETTINGS,
    );
    if (!action) {
      return undefined;
    }
    if (action.action === "delete") {
      return `${SITE_SETTINGS} cannot be deleted`;
    }
    try {
      const settings = JSON.parse(action.content) as unknown;
      const ok =
        typeof settings === "object" &&
        settings !== null &&
        !Array.isArray(settings) &&
        Object.keys(settings).every((key) => key === "home") &&
        (!("home" in settings) ||
          (typeof settings.home === "string" &&
            /^[a-z0-9][a-z0-9-]*$/.test(settings.home)));
      return ok ? undefined : `${SITE_SETTINGS}: expected { "home": "<page>" }`;
    } catch (error) {
      return `${SITE_SETTINGS}: invalid JSON (${(error as Error).message})`;
    }
  };

  /**
   * Story files are JSON under a size cap; a story's two documents must
   * validate together, the one not in this commit read from the repo.
   * Returns an error message, or undefined when all is well.
   */
  const validateStoryActions = async (
    actions: CommitAction[],
  ): Promise<string | undefined> => {
    const written = new Map<string, string>();
    for (const action of actions) {
      if (!isStoryJson(action.path) || action.action === "delete") {
        continue;
      }
      if (Buffer.byteLength(action.content) > MAX_STORY_FILE_BYTES) {
        return `${action.path}: over ${MAX_STORY_FILE_BYTES / 1024 / 1024} MB, put it in the media library`;
      }
      try {
        JSON.parse(action.content);
      } catch (error) {
        return `${action.path}: invalid JSON (${(error as Error).message})`;
      }
      written.set(action.path, action.content);
    }
    const slugs = new Set(
      [...written.keys()].flatMap((path) => storyDocument(path)?.slug ?? []),
    );
    for (const slug of slugs) {
      const document = async (file: "story" | "views") => {
        const path = `stories/${slug}/${file}.json`;
        const content = written.get(path) ?? (await repo.read(path))?.content;
        return content === undefined ? undefined : JSON.parse(content);
      };
      const [story, views] = [await document("story"), await document("views")];
      if (story === undefined || views === undefined) {
        // A new story: its other document comes in a later commit.
        continue;
      }
      try {
        parseStoryDocuments(story, views, { layouts: env.storyLayouts });
      } catch (error) {
        return `stories/${slug}: ${(error as Error).message}`;
      }
    }
    return undefined;
  };

  // ---- Media -------------------------------------------------------------

  const readManifest = async () => {
    const file = await repo.read(MEDIA_MANIFEST);
    return {
      entries: file ? (JSON.parse(file.content) as MediaEntry[]) : [],
      lastCommitId: file?.commit?.id,
    };
  };

  /** Manifest edits are server-side: retry on a concurrent change. */
  const updateManifest = async (
    c: Context<Vars>,
    message: string,
    change: (entries: MediaEntry[]) => MediaEntry[],
  ) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { entries, lastCommitId } = await readManifest();
      const content = `${JSON.stringify(change(entries), null, 2)}\n`;
      try {
        await repo.commit({
          message,
          author: c.get("user"),
          actions: [
            lastCommitId
              ? {
                  action: "update",
                  path: MEDIA_MANIFEST,
                  content,
                  lastCommitId,
                }
              : { action: "create", path: MEDIA_MANIFEST, content },
          ],
        });
        deps.onCommit?.();
        return;
      } catch (error) {
        if (!(error instanceof ConflictError)) {
          throw error;
        }
      }
    }
    throw new Error("media.json kept changing, try again");
  };

  app.get("/api/media", async (c) => c.json((await readManifest()).entries));

  app.post(
    "/api/media",
    bodyLimit({
      maxSize: MAX_UPLOAD_BYTES,
      onError: (c) => c.json({ error: "file too large (max 60 MB)" }, 413),
    }),
    async (c) => {
      const form = await c.req.parseBody();
      const file = form.file;
      if (!(file instanceof File)) {
        return c.json({ error: "file field required" }, 400);
      }
      try {
        const entry = await processUpload(
          store,
          {
            name: file.name,
            type: file.type,
            data: Buffer.from(await file.arrayBuffer()),
          },
          c.get("user").username,
        );
        let stored = entry;
        await updateManifest(c, `media: add ${entry.id}`, (entries) => {
          // Same bytes, same name: keep the descriptions already written.
          const previous = entries.find((existing) => existing.id === entry.id);
          stored = previous ? { ...entry, alt: { ...previous.alt } } : entry;
          return [
            stored,
            ...entries.filter((existing) => existing.id !== entry.id),
          ];
        });
        return c.json(stored);
      } catch (error) {
        if (error instanceof UploadError) {
          return c.json({ error: error.message }, 415);
        }
        const message = (error as Error).message;
        if (
          /unsupported image format|Input buffer|pixel limit/i.test(message)
        ) {
          return c.json({ error: `Unreadable image: ${message}` }, 415);
        }
        throw error;
      }
    },
  );

  app.patch("/api/media/:id", async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json<{ alt?: Record<string, string> }>();
    const alt = Object.fromEntries(
      Object.entries(body.alt ?? {})
        .filter(([locale]) => /^[a-z]{2}$/.test(locale))
        .map(([locale, text]) => [locale, clean(String(text), 300)]),
    );
    let found = false;
    await updateManifest(c, `media: describe ${id}`, (entries) =>
      entries.map((entry) => {
        if (entry.id !== id) {
          return entry;
        }
        found = true;
        return { ...entry, alt: { ...entry.alt, ...alt } };
      }),
    );
    return found ? c.json({ ok: true }) : c.json({ error: "not found" }, 404);
  });

  app.get("/api/status", async (c) =>
    c.json({
      head: await repo.head(),
      build: deps.status?.() ?? null,
      siteUrl: siteUrl(env),
    }),
  );

  app.route("/", mediaRoutes(store));

  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}

export function siteUrl(env: Env): string {
  return (
    env.siteUrl ||
    (env.mode !== "gitlab" ? `http://localhost:${env.sitePort}` : "")
  );
}

/** Public media, proxied from the bucket (a CDN does this in production). */
export function mediaRoutes(store: Store) {
  const routes = new Hono();
  routes.get("/media/:key", async (c) => {
    const key = c.req.param("key");
    if (!/^[a-z0-9][a-z0-9.-]*$/.test(key)) {
      return c.notFound();
    }
    const object = await store.get(key);
    if (!object?.Body) {
      return c.notFound();
    }
    const body = await object.Body.transformToByteArray();
    return c.body(body as Uint8Array<ArrayBuffer>, 200, {
      "content-type": object.ContentType ?? "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      // An SVG opened directly cannot run anything.
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "cross-origin-resource-policy": "cross-origin",
    });
  });
  return routes;
}

/** Origin of the site's story preview page, framed by the editor. */
function previewOrigin(env: Env): string[] {
  try {
    return [new URL(siteUrl(env)).origin];
  } catch {
    return [];
  }
}
