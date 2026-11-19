import { h, type VNode } from "preact";
import { renderToString } from "preact-render-to-string";
import type { BaseData, Entry, PageContext, SiteConfig } from "./config.ts";
import { markdownToHtml, splitFrontmatter } from "./markdown.ts";
import type { ContentSource } from "./source.ts";

export interface BuildOptions {
  /** Include `status: draft` entries (editor preview only, never deploy). */
  drafts?: boolean;
}

export interface BuildIssue {
  path: string;
  message: string;
}

export interface BuildResult {
  /** Output file path (e.g. `en/news/x/index.html`) to HTML. */
  pages: Map<string, string>;
  entries: Entry[];
  issues: BuildIssue[];
}

const ENTRY_PATH = /^(?<locale>[^/]+)\/(?<slug>[a-z0-9][a-z0-9-]*)\.md$/;

export function fillRoute(
  pattern: string,
  params: Record<string, string>,
): string {
  return pattern.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = params[key];
    if (value === undefined) {
      throw new Error(`Route "${pattern}" needs {${key}}`);
    }
    return value;
  });
}

/** `/en/news/x/` -> `en/news/x/index.html`. */
export function outputPath(url: string): string {
  const clean = url.replace(/^\/+/, "");
  if (clean === "" || clean.endsWith("/")) {
    return `${clean}index.html`;
  }
  return clean;
}

export async function loadEntries(
  site: SiteConfig,
  source: ContentSource,
  options: BuildOptions = {},
): Promise<{ entries: Entry[]; issues: BuildIssue[] }> {
  const entries: Entry[] = [];
  const issues: BuildIssue[] = [];

  for (const [name, collection] of Object.entries(site.collections)) {
    const dir = collection.dir.replace(/\/+$/, "");
    for (const path of await source.list(dir)) {
      const match = ENTRY_PATH.exec(path.slice(dir.length + 1));
      if (!match?.groups) {
        if (path.endsWith(".md")) {
          issues.push({
            path,
            message: "Expected <locale>/<slug>.md (lowercase slug)",
          });
        }
        continue;
      }
      const { locale = "", slug = "" } = match.groups;
      if (!site.locales.includes(locale)) {
        issues.push({ path, message: `Unknown locale "${locale}"` });
        continue;
      }
      try {
        const { data, body } = splitFrontmatter(await source.read(path));
        const parsed = collection.schema.safeParse(data);
        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            issues.push({
              path,
              message: `${issue.path.join(".") || "(root)"}: ${issue.message}`,
            });
          }
          continue;
        }
        if (parsed.data.status === "draft" && !options.drafts) {
          continue;
        }
        entries.push({
          collection: name,
          locale,
          slug,
          path,
          url: fillRoute(collection.route, { locale, slug }),
          data: parsed.data,
          body,
          html: await markdownToHtml(body),
          translations: {},
        });
      } catch (error) {
        issues.push({ path, message: (error as Error).message });
      }
    }
  }

  // Extra data (e.g. an embedded story): an entry whose load fails is
  // reported and left out, so it never renders half-built.
  const context = { site, read: (path: string) => source.read(path) };
  const loaded: Entry[] = [];
  for (const entry of entries) {
    const load = site.collections[entry.collection]?.load;
    if (!load) {
      loaded.push(entry);
      continue;
    }
    try {
      entry.extra = await load(entry, context);
      loaded.push(entry);
    } catch (error) {
      issues.push({ path: entry.path, message: (error as Error).message });
    }
  }

  linkTranslations(loaded, issues);
  return { entries: sortEntries(site, loaded), issues };
}

function linkTranslations(entries: Entry[], issues: BuildIssue[]): void {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = `${entry.collection}:${entry.data.translationKey ?? entry.slug}`;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  for (const group of groups.values()) {
    for (const entry of group) {
      for (const other of group) {
        if (other === entry) {
          continue;
        }
        if (other.locale === entry.locale) {
          issues.push({
            path: other.path,
            message: `Duplicate ${other.locale} translation of ${entry.path}`,
          });
          continue;
        }
        entry.translations[other.locale] = other.url;
      }
    }
  }
}

function sortEntries(site: SiteConfig, entries: Entry[]): Entry[] {
  const time = (entry: Entry<BaseData>) => entry.data.date?.getTime() ?? 0;
  return [...entries].sort((a, b) => {
    if (a.collection !== b.collection) {
      return a.collection.localeCompare(b.collection);
    }
    if (
      site.collections[a.collection]?.sortByDate !== false &&
      time(a) !== time(b)
    ) {
      return time(b) - time(a);
    }
    return a.slug.localeCompare(b.slug);
  });
}

function renderPage<P>(node: VNode<P>): string {
  return `<!doctype html>\n${renderToString(node as VNode)}\n`;
}

export async function build(
  site: SiteConfig,
  source: ContentSource,
  options: BuildOptions = {},
): Promise<BuildResult> {
  const { entries, issues } = await loadEntries(site, source, options);
  const pages = new Map<string, string>();
  /** Files that only redirect: kept out of the sitemap. */
  const redirects = new Set<string>();
  // The chosen home page moves to `/{locale}/`; its own URL redirects there.
  const homeRedirects = await applyHomePage(site, source, entries, issues);

  const addPage = (url: string, html: string) => {
    const file = outputPath(url);
    if (pages.has(file)) {
      issues.push({ path: url, message: "Two pages share this URL" });
    }
    pages.set(file, html);
  };

  const context = (
    locale: string,
    alternates: Record<string, string>,
  ): PageContext => ({
    site,
    locale,
    entries,
    alternates,
  });

  const addRedirect = (from: string, to: string) => {
    addPage(from, redirectPage(to));
    redirects.add(outputPath(from));
  };

  for (const entry of entries) {
    const collection = site.collections[entry.collection];
    if (!collection) {
      continue;
    }
    const target = collection.redirect?.(entry);
    if (target !== undefined) {
      if (isRedirectTarget(target)) {
        addRedirect(entry.url, target);
      } else {
        issues.push({
          path: entry.path,
          message: `Redirect target must be a site path or an https address: ${target}`,
        });
      }
      continue;
    }
    const props = { ...context(entry.locale, entry.translations), entry };
    addPage(entry.url, renderPage(h(collection.template, props)));
  }

  for (const [name, collection] of Object.entries(site.collections)) {
    const index = collection.index;
    if (!index) {
      continue;
    }
    const alternates = Object.fromEntries(
      site.locales.map((locale) => [
        locale,
        fillRoute(index.route, { locale }),
      ]),
    );
    for (const locale of site.locales) {
      const items = entries.filter(
        (e) => e.collection === name && e.locale === locale,
      );
      const url = fillRoute(index.route, { locale });
      const others = Object.fromEntries(
        Object.entries(alternates).filter(([other]) => other !== locale),
      );
      const props = { ...context(locale, others), collection: name, items };
      addPage(url, renderPage(h(index.template, props)));
    }
  }

  for (const [from, to] of homeRedirects) {
    addRedirect(from, to);
  }
  addRedirect(
    "/",
    fillRoute(site.home ?? "/{locale}/", { locale: site.defaultLocale }),
  );
  addPage(
    "/sitemap.xml",
    sitemap(
      site,
      [...pages.keys()].filter((file) => !redirects.has(file)),
    ),
  );
  return { pages, entries, issues };
}

/**
 * Moves the home page chosen in the settings file to `/{locale}/`: its
 * entries get that URL (links follow), translations point at the other
 * locales' roots. Returns the redirects from the entries' own URLs.
 */
async function applyHomePage(
  site: SiteConfig,
  source: ContentSource,
  entries: Entry[],
  issues: BuildIssue[],
): Promise<Map<string, string>> {
  const redirects = new Map<string, string>();
  const home = site.homePage;
  if (!home) {
    return redirects;
  }
  let key: unknown;
  try {
    const settings = JSON.parse(await source.read(home.settings)) as Record<
      string,
      unknown
    >;
    key = settings[home.field ?? "home"];
  } catch (error) {
    if (!/not found|ENOENT/i.test((error as Error).message)) {
      issues.push({ path: home.settings, message: (error as Error).message });
    }
    return redirects;
  }
  if (typeof key !== "string" || key === "") {
    return redirects;
  }
  const chosen = entries.filter(
    (entry) =>
      entry.collection === home.collection &&
      (entry.data.translationKey ?? entry.slug) === key,
  );
  if (chosen.length === 0) {
    issues.push({
      path: home.settings,
      message: `Home page "${key}" is not a published ${home.collection} entry`,
    });
    return redirects;
  }
  const redirect = site.collections[home.collection]?.redirect;
  if (chosen.some((entry) => redirect?.(entry))) {
    issues.push({
      path: home.settings,
      message: `Home page "${key}" is a redirect`,
    });
    return redirects;
  }
  const root = (locale: string) => fillRoute("/{locale}/", { locale });
  for (const entry of chosen) {
    redirects.set(entry.url, root(entry.locale));
    entry.url = root(entry.locale);
  }
  for (const entry of chosen) {
    entry.translations = Object.fromEntries(
      Object.keys(entry.translations).map((locale) => [locale, root(locale)]),
    );
  }
  return redirects;
}

/**
 * A redirect target: a root-relative path on this site, or an absolute
 * https address. No other scheme, no protocol-relative `//host`, and no
 * backslash or whitespace, which browsers may read as another host.
 */
export function isRedirectTarget(value: unknown): value is string {
  if (typeof value !== "string" || value === "" || /[\s\\]/.test(value)) {
    return false;
  }
  if (value.startsWith("/")) {
    return !value.startsWith("//");
  }
  if (!value.startsWith("https://")) {
    return false;
  }
  try {
    return new URL(value).hostname !== "";
  } catch {
    return false;
  }
}

function redirectPage(target: string): string {
  // Targets can come from content: escape them as attribute values.
  const href = target.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html>\n<meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${href}"><link rel="canonical" href="${href}"><a href="${href}">${href}</a>\n`;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

function sitemap(site: SiteConfig, files: string[]): string {
  const origin = site.url.replace(/\/+$/, "");
  const urls = files
    .filter((file) => file.endsWith("index.html") && file !== "index.html")
    .map((file) => `/${file.slice(0, -"index.html".length)}`)
    .sort()
    .map((url) => `  <url><loc>${escapeXml(origin + url)}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
