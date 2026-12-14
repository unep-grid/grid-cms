import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tsImport } from "tsx/esm/api";
import type { BuildIssue, ContentSource, SiteConfig } from "@fxi/gridstatic";
import { buildToDisk } from "@fxi/gridstatic/node";

export interface BuildStatus {
  state: "idle" | "building" | "live" | "failed";
  commit?: string;
  startedAt?: string;
  finishedAt?: string;
  pages?: number;
  issues: BuildIssue[];
  error?: string;
}

/**
 * Stand-in for CI in the demo: rebuilds the site after each commit.
 * Builds never overlap, and a commit landing during a build queues
 * exactly one more build, so the newest commit always deploys last.
 */
export function siteBuilder(options: {
  workdir: () => Promise<string>;
  head: () => Promise<string>;
  source?: (commit: string) => Promise<ContentSource>;
  outDir: string;
  /** Extra folders copied into the build, e.g. island scripts. */
  publicDirs?: string[];
}) {
  let status: BuildStatus = { state: "idle", issues: [] };
  let running: Promise<void> | undefined;
  let queued = false;
  let config: SiteConfig | undefined;

  const loadConfig = async (root: string) => {
    if (!config) {
      const url = pathToFileURL(join(root, "gridcms.config.ts")).href;
      const module = (await tsImport(url, import.meta.url)) as {
        default: SiteConfig;
      };
      config = module.default;
    }
    return config;
  };

  const runOnce = async () => {
    status = {
      state: "building",
      startedAt: new Date().toISOString(),
      issues: [],
    };
    try {
      const root = await options.workdir();
      const commit = await options.head();
      status.commit = commit;
      const result = await buildToDisk(await loadConfig(root), {
        root,
        source: await options.source?.(commit),
        outDir: options.outDir,
        publicDirs: options.publicDirs,
      });
      status = {
        state: result.issues.length > 0 ? "failed" : "live",
        commit,
        startedAt: status.startedAt,
        finishedAt: new Date().toISOString(),
        pages: result.pages.size,
        issues: result.issues,
      };
    } catch (error) {
      status = {
        ...status,
        state: "failed",
        finishedAt: new Date().toISOString(),
        error: (error as Error).message,
        issues: [],
      };
    }
  };

  const trigger = (): Promise<void> => {
    if (running) {
      queued = true;
      return running;
    }
    running = (async () => {
      do {
        queued = false;
        await runOnce();
      } while (queued);
      running = undefined;
    })();
    return running;
  };

  return {
    trigger,
    status: () => status,
  };
}
