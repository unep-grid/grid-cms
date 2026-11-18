import { z } from "zod";
import { baseSchema, defineCollection, defineConfig } from "@fxi/gridstatic";
import { EMBED_HOSTS, embedUrlField, isAllowedEmbed } from "./embeds.ts";
import { loadEntryStory, storyAssets, storyField } from "./stories.ts";
import {
  ArticlePage,
  NewsIndex,
  Page,
  StoriesIndex,
} from "./templates/pages.tsx";

const imageField = z
  .string()
  .optional()
  .meta({ widget: "image", description: "Cover image" });

const news = defineCollection({
  dir: "content/news",
  label: { en: "News", fr: "Actualités" },
  schema: baseSchema.extend({
    summary: z.string().max(300).optional(),
    categories: z.array(z.string()).default([]),
    image: imageField,
  }),
  route: "/{locale}/news/{slug}/",
  template: ArticlePage,
  index: { route: "/{locale}/news/", template: NewsIndex },
});

/** What a page shows. More types come as templates, never as collections. */
export const PAGE_TYPES = ["page", "story", "embed"] as const;

/**
 * Every page, whatever its type, at `/{locale}/{slug}/`. The Markdown body
 * is the page (`page`), or follows the story (`story`) or the frame
 * (`embed`). `/{locale}/stories/` lists the story pages.
 */
const pages = defineCollection({
  dir: "content/pages",
  label: { en: "Pages", fr: "Pages" },
  schema: baseSchema
    .extend({
      type: z
        .enum(PAGE_TYPES)
        .default("page")
        .meta({ widget: "page-type", description: "What the page shows" }),
      story: storyField.meta({
        widget: "story",
        description: "Story shown on this page",
        when: { type: "story" },
      }),
      embed: embedUrlField.meta({
        description: `Address of the embedded app (${EMBED_HOSTS.join(", ")})`,
        when: { type: "embed" },
      }),
      embedHeight: z
        .number()
        .int()
        .min(200)
        .max(4000)
        .optional()
        .meta({ description: "Frame height, px", when: { type: "embed" } }),
      summary: z.string().max(300).optional(),
      image: imageField,
    })
    .refine((data) => data.type !== "story" || Boolean(data.story), {
      message: "A story page needs a story",
      path: ["story"],
    })
    .refine((data) => data.type !== "embed" || isAllowedEmbed(data.embed), {
      message: `An embed page needs an https address on ${EMBED_HOSTS.join(", ")}`,
      path: ["embed"],
    }),
  route: "/{locale}/{slug}/",
  template: Page,
  index: { route: "/{locale}/stories/", template: StoriesIndex },
  sortByDate: false,
  load: loadEntryStory,
});

export default defineConfig({
  title: { en: "GRID-Geneva", fr: "GRID-Genève" },
  url: "https://next.unepgrid.ch",
  locales: ["en", "fr"],
  defaultLocale: "en",
  collections: { pages, news },
  // The home page: a page chosen in the editor (Pages list, Home column).
  homePage: { collection: "pages", settings: "content/site.json" },
  publicDir: "public",
  assets: storyAssets,
});
