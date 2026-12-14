import {
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { SiteConfig } from "./config.ts";
import { build, type BuildOptions, type BuildResult } from "./build.ts";
import type { ContentSource } from "./source.ts";

/** A repo-relative path resolved under `base`; throws if it escapes. */
function inside(base: string, path: string): string {
  const full = resolve(base, path);
  if (full !== base && !full.startsWith(base + sep)) {
    throw new Error(`Path escapes the site root: ${path}`);
  }
  return full;
}

const ignoreMissing = (error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") {
    throw error;
  }
};

/** Reads repo-relative paths from a site folder on disk. */
export function fsSource(root: string): ContentSource {
  const base = resolve(root);
  return {
    async list(dir) {
      const full = inside(base, dir);
      let entries;
      try {
        entries = await readdir(full, { recursive: true, withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return [];
        }
        throw error;
      }
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) =>
          relative(base, join(entry.parentPath, entry.name))
            .split(sep)
            .join("/"),
        )
        .sort();
    },
    async read(path) {
      return readFile(inside(base, path), "utf8");
    },
  };
}

export interface WriteOptions extends BuildOptions {
  /** Optional read-only content snapshot. Design files still come from root. */
  source?: ContentSource;
  root: string;
  outDir: string;
  /** Extra folders copied to the output root, e.g. built island scripts. */
  publicDirs?: string[];
}

/**
 * Builds the site into `outDir`. A build with issues writes nothing, so the
 * previous output stays live; a good build is written beside it and swapped
 * in, so readers never see a half-written site.
 */
export async function buildToDisk(
  site: SiteConfig,
  options: WriteOptions,
): Promise<BuildResult> {
  const root = resolve(options.root);
  const result = await build(site, options.source ?? fsSource(root), options);
  if (result.issues.length > 0) {
    return result;
  }
  const final = resolve(root, options.outDir);
  const out = `${final}.next`;
  const previous = `${final}.prev`;
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const publicDirs = [
    ...(site.publicDir ? [resolve(root, site.publicDir)] : []),
    ...(options.publicDirs ?? []).map((dir) => resolve(dir)),
  ];
  for (const dir of publicDirs) {
    await cp(dir, out, { recursive: true }).catch(ignoreMissing);
  }
  // Files of published entries only (stories, their data and posters).
  for (const path of new Set(site.assets?.(result.entries) ?? [])) {
    if (options.source) {
      // Read published story files from the same revision as the pages.
      for (const file of await options.source.list(path)) {
        if (!file.startsWith(path + "/")) {
          throw new Error("Invalid asset path");
        }
        const target = inside(out, file);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, await options.source.read(file));
      }
      continue;
    }
    await cp(inside(root, path), inside(out, path), {
      recursive: true,
    }).catch(ignoreMissing);
  }
  for (const [file, html] of result.pages) {
    const target = join(out, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, html);
  }
  await rm(previous, { recursive: true, force: true });
  await rename(final, previous).catch(ignoreMissing);
  await rename(out, final);
  await rm(previous, { recursive: true, force: true });
  return result;
}
