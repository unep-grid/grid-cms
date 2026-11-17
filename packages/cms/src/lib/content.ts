import { splitFrontmatter } from "@fxi/gridstatic";
import site from "@site/gridcms.config.ts";
import { stringify } from "yaml";
import type { CommitInfo, RepoFile } from "./api";

export { site };

export interface LocaleFile {
  locale: string;
  slug: string;
  path: string;
  data: Record<string, unknown>;
  body: string;
  raw: string;
  commit?: CommitInfo;
}

/** One entry across its languages. */
export interface Doc {
  collection: string;
  /** translationKey, or the shared slug. Used in editor URLs. */
  key: string;
  files: Record<string, LocaleFile>;
  updated?: CommitInfo;
}

export const collections = Object.entries(site.collections).map(
  ([name, config]) => ({
    name,
    ...config,
  }),
);

export function collectionOf(path: string) {
  return collections.find((collection) =>
    path.startsWith(`${collection.dir}/`),
  );
}

export function filePath(
  collection: string,
  locale: string,
  slug: string,
): string {
  const dir = site.collections[collection]?.dir ?? `content/${collection}`;
  return `${dir}/${locale}/${slug}.md`;
}

export function parseFile(file: RepoFile): LocaleFile | undefined {
  const collection = collectionOf(file.path);
  if (!collection) {
    return undefined;
  }
  const match = /^([^/]+)\/([a-z0-9][a-z0-9-]*)\.md$/.exec(
    file.path.slice(collection.dir.length + 1),
  );
  if (!match) {
    return undefined;
  }
  let data: Record<string, unknown> = {};
  let body = file.content;
  try {
    ({ data, body } = splitFrontmatter(file.content));
  } catch {
    // Broken YAML: open it anyway, the form shows what is missing.
  }
  return {
    locale: match[1] ?? "",
    slug: match[2] ?? "",
    path: file.path,
    data,
    body: body.replace(/^\n+/, ""),
    raw: file.content,
    commit: file.commit,
  };
}

export function groupDocs(files: RepoFile[]): Doc[] {
  const docs = new Map<string, Doc>();
  for (const file of files) {
    const parsed = parseFile(file);
    const collection = collectionOf(file.path);
    if (!parsed || !collection) {
      continue;
    }
    const key = String(parsed.data.translationKey ?? parsed.slug);
    const id = `${collection.name}:${key}`;
    const doc = docs.get(id) ?? { collection: collection.name, key, files: {} };
    doc.files[parsed.locale] = parsed;
    if (
      parsed.commit &&
      (!doc.updated || parsed.commit.date > doc.updated.date)
    ) {
      doc.updated = parsed.commit;
    }
    docs.set(id, doc);
  }
  return [...docs.values()].sort((a, b) =>
    (b.updated?.date ?? "").localeCompare(a.updated?.date ?? ""),
  );
}

export function docTitle(doc: Doc, locale: string): string {
  const file =
    doc.files[locale] ??
    doc.files[site.defaultLocale] ??
    Object.values(doc.files)[0];
  return String(file?.data.title ?? doc.key);
}

const FIRST_KEYS = ["title", "status", "date", "translationKey"];

/** Stable frontmatter: known keys first, then the rest in their order. */
export function serialize(data: Record<string, unknown>, body: string): string {
  const ordered: Record<string, unknown> = {};
  for (const key of [...FIRST_KEYS, ...Object.keys(data)]) {
    const value = data[key];
    if (
      key in ordered ||
      value === undefined ||
      value === "" ||
      value === null
    ) {
      continue;
    }
    if (Array.isArray(value) && value.length === 0) {
      continue;
    }
    ordered[key] =
      value instanceof Date ? value.toISOString().slice(0, 10) : value;
  }
  const yaml = stringify(ordered, { lineWidth: 0 }).trimEnd();
  return `---\n${yaml}\n---\n\n${body.trim()}\n`;
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export const LOCALE_NAMES: Record<string, string> = {
  en: "English",
  fr: "Français",
  es: "Español",
  de: "Deutsch",
  ar: "العربية",
  zh: "中文",
  ru: "Русский",
};
