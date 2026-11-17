import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

export interface Env {
  mode: "mock" | "gitlab";
  port: number;
  sitePort: number;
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

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const get = (name: string, fallback = "") => source[name] ?? fallback;
  const mode = get("GRIDCMS_MODE", "mock");
  if (mode !== "mock" && mode !== "gitlab") {
    throw new Error(`GRIDCMS_MODE must be mock or gitlab, got "${mode}"`);
  }
  let sessionSecret = get("SESSION_SECRET");
  if (!sessionSecret) {
    if (mode === "gitlab") {
      throw new Error("SESSION_SECRET is required in gitlab mode");
    }
    // Dev only: sessions end when the server restarts.
    sessionSecret = randomBytes(32).toString("hex");
  }
  const port = Number(get("PORT", "8787"));
  const publicUrl = get("PUBLIC_URL", `http://localhost:${port}`);
  return {
    mode,
    port,
    sitePort: Number(get("SITE_PORT", "8788")),
    publicUrl,
    dataDir: resolve(get("DATA_DIR", resolve(root, ".data"))),
    seedDir: resolve(get("SEED_DIR", resolve(root, "examples/site"))),
    sessionSecret,
    secureCookies: publicUrl.startsWith("https://"),
    cmsDist: source.CMS_DIST ? resolve(source.CMS_DIST) : undefined,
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
