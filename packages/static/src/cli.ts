#!/usr/bin/env -S npx tsx
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { tsImport } from "tsx/esm/api";
import type { SiteConfig } from "./config.ts";
import { buildToDisk } from "./node.ts";

const USAGE = `gridstatic build [--root .] [--config gridcms.config.ts] [--out dist] [--public dir]... [--drafts]`;

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: "string", default: "." },
      config: { type: "string", default: "gridcms.config.ts" },
      out: { type: "string", default: "dist" },
      public: { type: "string", multiple: true, default: [] },
      drafts: { type: "boolean", default: false },
    },
  });
  if (positionals[0] !== "build") {
    console.error(USAGE);
    return 2;
  }
  const root = resolve(values.root);
  const configUrl = pathToFileURL(resolve(root, values.config)).href;
  const module = (await tsImport(configUrl, import.meta.url)) as {
    default?: SiteConfig;
  };
  if (!module.default) {
    console.error(`${values.config} must export the site config as default`);
    return 1;
  }
  const started = performance.now();
  const result = await buildToDisk(module.default, {
    root,
    outDir: values.out,
    publicDirs: values.public.map((dir) => resolve(root, dir)),
    drafts: values.drafts,
  });
  for (const issue of result.issues) {
    console.error(`✗ ${issue.path}: ${issue.message}`);
  }
  const ms = Math.round(performance.now() - started);
  console.log(
    `${result.pages.size} files, ${result.entries.length} entries, ${ms} ms`,
  );
  return result.issues.length > 0 ? 1 : 0;
}

process.exitCode = await main();
