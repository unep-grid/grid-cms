import { z } from "zod";
import { baseSchema, defineCollection, defineConfig } from "@fxi/gridstatic";
import { ArticlePage, NewsIndex, StaticPage } from "./templates/pages.tsx";

const news = defineCollection({
  dir: "content/news",
  label: { en: "News", fr: "Actualités" },
  schema: baseSchema.extend({
    summary: z.string().max(300).optional(),
    categories: z.array(z.string()).default([]),
    image: z
      .string()
      .optional()
      .meta({ widget: "image", description: "Cover image" }),
  }),
  route: "/{locale}/news/{slug}/",
  template: ArticlePage,
  index: { route: "/{locale}/news/", template: NewsIndex },
});

const pages = defineCollection({
  dir: "content/pages",
  label: { en: "Pages", fr: "Pages" },
  schema: baseSchema,
  route: "/{locale}/{slug}/",
  template: StaticPage,
  sortByDate: false,
});

export default defineConfig({
  title: { en: "GRID-Geneva", fr: "GRID-Genève" },
  url: "https://next.unepgrid.ch",
  locales: ["en", "fr"],
  defaultLocale: "en",
  collections: { news, pages },
  home: "/{locale}/news/",
  publicDir: "public",
});
