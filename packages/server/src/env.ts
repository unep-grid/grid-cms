import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface Env {
  mode: "mock" | "gitlab" | "github";
  port: number;
  sitePort: number;
  siteUrl?: string;
  /** Public origin of the CMS, for OAuth redirects. */
  publicUrl: string;
  /** Working copy of the site repo (mock mode) and the build output. */
  dataDir: string;
  /** Seed for the mock repo. */
  seedDir: string;
  sessionSecret: string;
  secureCookies: boolean;
  /** Built CMS assets to serve (production). */
  cmsDist?: string;
  /** Scene layouts the site's story adapter renders: validates story.json. */
  storyLayouts: string[];
  /** Built island scripts copied into the demo site build. */
  islandsDir: string;
  gitlab: {
    url: string;
    clientId: string;
    clientSecret: string;
    projectId: string;
    projectToken: string;
    /** Group whose members may edit (path or id). */
    editorGroup: string;
    branch: string;
  };
  s3: {
    endpoint: string;
    region: string;
    bucket: string;
    prefix: string;
    key: string;
    secret: string;
  };
}

const root = resolve(import.meta.dirname, "../../..");

function demoSecret(dataDir: string): string {
  const file = join(dataDir, "session.key");
  try {
    const saved = readFileSync(file, "utf8").trim();
    if (saved.length >= 32) {
      return saved;
    }
  } catch {
    // first start
  }
  const secret = randomBytes(32).toString("hex");
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(file, `${secret}\n`, { mode: 0o600 });
  return secret;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const get = (name: string, fallback = "") => source[name] ?? fallback;
  const mode = get("GRIDCMS_MODE", "mock");
  if (mode !== "mock" && mode !== "gitlab" && mode !== "github") {
    throw new Error(
      `GRIDCMS_MODE must be mock, github or gitlab, got "${mode}"`,
    );
  }
  if (
    mode === "github" &&
    (source.GRIDCMS_WORKER !== "1" || !source.SESSION_SECRET)
  ) {
    throw new Error("GitHub mode requires the Rust backend");
  }
  const dataDir = resolve(get("DATA_DIR", resolve(root, ".data")));
  let sessionSecret = get("SESSION_SECRET");
  if (!sessionSecret) {
    if (mode === "gitlab") {
      throw new Error("SESSION_SECRET is required in gitlab mode");
    }
    // Demo only: a key kept in the data dir, so `tsx watch` restarts do not
    // sign everyone out and lose their unsaved drafts.
    sessionSecret = demoSecret(dataDir);
  }
  const port = Number(get("PORT", "8787"));
  const publicUrl = get("PUBLIC_URL", `http://localhost:${port}`);
  return {
    mode,
    port,
    siteUrl: source.SITE_URL,
    sitePort: Number(get("SITE_PORT", "8788")),
    publicUrl,
    dataDir,
    seedDir: resolve(get("SEED_DIR", resolve(root, "examples/site"))),
    sessionSecret,
    secureCookies: publicUrl.startsWith("https://"),
    cmsDist: source.CMS_DIST ? resolve(source.CMS_DIST) : undefined,
    // The layouts of @fxi/projversor/story (STORY_LAYOUTS).
    storyLayouts: get("STORY_LAYOUTS", "intro,left,right,stage")
      .split(",")
      .map((layout) => layout.trim())
      .filter(Boolean),
    islandsDir: resolve(
      get("ISLANDS_DIR", resolve(root, "examples/site/dist-islands")),
    ),
    gitlab: {
      url: get("GITLAB_URL", "https://gitlab.com").replace(/\/+$/, ""),
      clientId: get("GITLAB_CLIENT_ID"),
      clientSecret: get("GITLAB_CLIENT_SECRET"),
      projectId: get("GITLAB_PROJECT_ID"),
      projectToken: get("GITLAB_PROJECT_TOKEN"),
      editorGroup: get("GITLAB_EDITOR_GROUP"),
      branch: get("GITLAB_BRANCH", "main"),
    },
    s3: {
      endpoint: get("S3_ENDPOINT", "https://sos-ch-gva-2.exo.io"),
      region: get("S3_REGION", "ch-gva-2"),
      bucket: get("S3_BUCKET", "unepgrid-site"),
      prefix: get("S3_PREFIX", "demo/"),
      key: get("S3_KEY"),
      secret: get("S3_SECRET"),
    },
  };
}
