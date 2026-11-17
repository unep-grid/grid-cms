import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { SiteConfig } from "./config.ts";
import { build, type BuildOptions, type BuildResult } from "./build.ts";
import type { ContentSource } from "./source.ts";

/** Reads repo-relative paths from a site folder on disk. */
export function fsSource(root: string): ContentSource {
  const base = resolve(root);
  const inside = (path: string) => {
    const full = resolve(base, path);
    if (full !== base && !full.startsWith(base + sep)) {
      throw new Error(`Path escapes the site root: ${path}`);
    }
    return full;
  };
  return {
    async list(dir) {
      const full = inside(dir);
      let names: string[];
      try {
        names = await readdir(full, { recursive: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return [];
        }
        throw error;
      }
      return names
        .map((name) => relative(base, join(full, name)).split(sep).join("/"))
        .filter((path) => path.endsWith(".md"))
        .sort();
    },
    async read(path) {
      return readFile(inside(path), "utf8");
    },
  };
}

export interface WriteOptions extends BuildOptions {
  root: string;
  outDir: string;
}

/** Builds the site and writes it to `outDir` (emptied first). */
export async function buildToDisk(
  site: SiteConfig,
  options: WriteOptions,
): Promise<BuildResult> {
  const result = await build(site, fsSource(options.root), options);
  const out = resolve(options.root, options.outDir);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  if (site.publicDir) {
    await cp(resolve(options.root, site.publicDir), out, {
      recursive: true,
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") {
        throw error;
      }
    });
  }
  for (const [file, html] of result.pages) {
    const target = join(out, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, html);
  }
  return result;
}
