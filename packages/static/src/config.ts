import { z } from "zod";
import type { ComponentChildren, VNode } from "preact";

/** Fields every entry has, whatever its collection. */
export const baseSchema = z.object({
  title: z.string().min(1),
  status: z.enum(["draft", "published"]).default("draft"),
  date: z.coerce.date().optional(),
  /** Links translations; defaults to the slug. */
  translationKey: z.string().optional(),
});

export type BaseData = z.infer<typeof baseSchema>;

export interface Entry<D extends BaseData = BaseData> {
  collection: string;
  locale: string;
  slug: string;
  /** Repo-relative source path, e.g. `content/news/en/el-nino.md`. */
  path: string;
  /** Public URL path, e.g. `/en/news/el-nino/`. */
  url: string;
  data: D;
  /** Raw Markdown body. */
  body: string;
  /** Sanitized HTML of the body. */
  html: string;
  /** Other locales of the same entry, by locale. */
  translations: Record<string, string>;
  /** What the collection's `load` returned for this entry, if any. */
  extra?: unknown;
}

/** What a collection's `load` can read. */
export interface LoadContext {
  site: SiteConfig;
  /** Repo-relative text file, e.g. `stories/el-nino/story.json`. */
  read(path: string): Promise<string>;
}

export interface PageContext {
  site: SiteConfig;
  locale: string;
  /** Published entries of every collection, for menus and lists. */
  entries: Entry[];
  /** URL of this page in the other locales. */
  alternates: Record<string, string>;
}

export type EntryTemplate<D extends BaseData = BaseData> = (
  props: PageContext & { entry: Entry<D> },
) => VNode;

export type ListTemplate<D extends BaseData = BaseData> = (
  props: PageContext & { collection: string; items: Entry<D>[] },
) => VNode;

export interface CollectionConfig<
  S extends z.ZodType<BaseData> = z.ZodType<BaseData>,
> {
  /** Folder holding `<locale>/<slug>.md`, repo-relative. */
  dir: string;
  label: Record<string, string>;
  schema: S;
  /** URL pattern with `{locale}` and `{slug}`. */
  route: string;
  template: EntryTemplate<z.infer<S>>;
  /** Optional per-locale index page; URL pattern with `{locale}`. */
  index?: { route: string; template: ListTemplate<z.infer<S>> };
  /** Newest first by `date`, unless false. */
  sortByDate?: boolean;
  /**
   * Extra data for an entry, beyond its Markdown (e.g. the story it
   * embeds), set as `entry.extra` before rendering. A throw is reported as
   * an issue of the entry, and the entry is not rendered.
   */
  load?: (entry: Entry<z.infer<S>>, context: LoadContext) => Promise<unknown>;
  /**
   * Where an entry sends visitors, if it only redirects: its URL gets a
   * redirect page instead of the template, kept out of the sitemap.
   */
  redirect?: (entry: Entry<z.infer<S>>) => string | undefined;
}

export interface SiteConfig {
  title: Record<string, string>;
  /** Absolute origin, for canonical and sitemap URLs. */
  url: string;
  locales: string[];
  defaultLocale: string;
  collections: Record<string, CollectionConfig>;
  /** Where `/` redirects, with `{locale}`; defaults to `/{locale}/`. */
  home?: string;
  /**
   * The home page: one entry of `collection`, chosen in a JSON settings file
   * (`{ "home": "<translationKey or slug>" }`), rendered at `/{locale}/`.
   * Its own URL redirects there, and links to it point there.
   */
  homePage?: { collection: string; settings: string; field?: string };
  /** Static files copied verbatim into the output (CI only). */
  publicDir?: string;
  /**
   * Repo-relative folders to publish with the pages, from the published
   * entries only: drafts never leak their files. CI only.
   */
  assets?: (entries: Entry[]) => string[];
}

export function defineCollection<S extends z.ZodType<BaseData>>(
  collection: CollectionConfig<S>,
): CollectionConfig {
  return collection as unknown as CollectionConfig;
}

export function defineConfig(config: SiteConfig): SiteConfig {
  if (!config.locales.includes(config.defaultLocale)) {
    throw new Error(
      `defaultLocale "${config.defaultLocale}" is not in locales`,
    );
  }
  return config;
}

export type { ComponentChildren };
