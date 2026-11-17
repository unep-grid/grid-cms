/**
 * Where content comes from. CI reads the working tree (node.ts), the
 * editor preview reads the repo through the server plus unsaved drafts.
 */
export interface ContentSource {
  /** Repo-relative file paths under `dir`, recursively. */
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<string>;
}

/** In-memory source; `overlay` layers unsaved drafts over another source. */
export function memorySource(
  files: Record<string, string>,
  base?: ContentSource,
): ContentSource {
  return {
    async list(dir) {
      const prefix = dir.endsWith("/") ? dir : `${dir}/`;
      const own = Object.keys(files).filter((path) => path.startsWith(prefix));
      const inherited = base ? await base.list(dir) : [];
      return [...new Set([...inherited, ...own])].sort();
    },
    async read(path) {
      const content = files[path];
      if (content !== undefined) {
        return content;
      }
      if (base) {
        return base.read(path);
      }
      throw new Error(`Not found: ${path}`);
    },
  };
}
