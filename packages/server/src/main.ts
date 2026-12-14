import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp, mediaRoutes, siteUrl } from "./app.ts";
import { siteBuilder } from "./builder.ts";
import { readEnv } from "./env.ts";
import { githubRepo, websiteClient, websiteConfig } from "./github.ts";
import { gitlabRepo } from "./gitlab.ts";
import { memoryStore, s3Store } from "./media.ts";
import { localRepo } from "./repo.ts";
import { sealer } from "./session.ts";

const env = readEnv();
if (Boolean(env.s3.key) !== Boolean(env.s3.secret)) {
  throw new Error("Set S3_KEY and S3_SECRET together");
}
if (
  process.env.REQUIRE_S3 === "1" &&
  (!env.s3.key || !env.s3.prefix.endsWith("/"))
) {
  throw new Error(
    "Staging requires S3 credentials and a dedicated prefix ending in /",
  );
}
const website = websiteConfig(process.env);
const remote =
  website && githubRepo(website.branch, env.seedDir, websiteClient(website));
const repo =
  remote ??
  (env.mode !== "gitlab"
    ? await localRepo(join(env.dataDir, "repo"), env.seedDir)
    : gitlabRepo(env.gitlab));
const store = env.s3.key ? s3Store(env.s3) : memoryStore();
const outDir = join(env.dataDir, "site-dist");
const builder =
  env.mode !== "gitlab"
    ? siteBuilder({
        workdir: repo.workdir,
        source: remote?.source,
        head: repo.head,
        outDir,
        publicDirs: [env.islandsDir],
      })
    : undefined;

const app = createApp({
  env,
  repo,
  store,
  sealer: await sealer(env.sessionSecret),
  onCommit: () => void builder?.trigger(),
  status: builder?.status,
});

if (env.cmsDist) {
  const root = env.cmsDist;
  app.use("/*", serveStatic({ root }));
  app.get("*", serveStatic({ root, path: "index.html" }));
}

const worker = process.env.GRIDCMS_WORKER === "1";
serve(
  {
    fetch: app.fetch,
    port: env.port,
    hostname: worker ? "127.0.0.1" : undefined,
  },
  () => {
    console.log(
      `gridcms server  http://localhost:${env.port}  (${env.mode} mode)`,
    );
    console.log(
      `  media store   ${env.s3.key ? `s3://${env.s3.bucket}/${env.s3.prefix}` : "memory (no S3_KEY)"}`,
    );
  },
);

if (builder && !worker) {
  // The built site, on its own origin (stands in for next.unepgrid.ch).
  const site = new Hono();
  site.route("/", mediaRoutes(store));
  site.use("/*", serveStatic({ root: resolve(outDir) }));
  serve({ fetch: site.fetch, port: env.sitePort }, () => {
    console.log(`  live site     ${siteUrl(env)}`);
  });
}
void builder?.trigger();
if (remote && builder) {
  // Pick up commits made outside the CMS and retry transient build failures.
  setInterval(async () => {
    const status = builder.status();
    if (status.state === "building") {
      return;
    }
    try {
      if (
        status.state === "failed" ||
        (await remote.head()) !== status.commit
      ) {
        await builder.trigger();
      }
    } catch {
      console.warn("Could not refresh GitHub site revision");
    }
  }, 60_000).unref();
}
