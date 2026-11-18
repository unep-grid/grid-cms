import { z } from "zod";
import { baseSchema, defineCollection, defineConfig } from "@fxi/gridstatic";
import { loadEntryStory, storyAssets, storyField } from "./stories.ts";
import {
  ArticlePage,
  HomePage,
  NewsIndex,
  StaticPage,
  StoriesIndex,
  StoryPage,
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

/** Standard pages; `story: <slug>` turns one into a story page. */
const pages = defineCollection({
  dir: "content/pages",
  label: { en: "Pages", fr: "Pages" },
  schema: baseSchema.extend({ story: storyField }),
  route: "/{locale}/{slug}/",
  template: StaticPage,
  sortByDate: false,
  load: loadEntryStory,
});

/** One entry per locale (`content/home/<locale>/home.md`), at `/{locale}/`. */
const home = defineCollection({
  dir: "content/home",
  label: { en: "Home page", fr: "Page d'accueil" },
  schema: baseSchema.extend({ story: storyField }),
  route: "/{locale}/",
  template: HomePage,
  sortByDate: false,
  load: loadEntryStory,
});

const stories = defineCollection({
  dir: "content/stories",
  label: { en: "Stories", fr: "Stories" },
  schema: baseSchema.extend({
    story: storyField,
    summary: z.string().max(300).optional(),
    image: imageField,
  }),
  route: "/{locale}/stories/{slug}/",
  template: StoryPage,
  index: { route: "/{locale}/stories/", template: StoriesIndex },
  load: loadEntryStory,
});

export default defineConfig({
  title: { en: "GRID-Geneva", fr: "GRID-Genève" },
  url: "https://next.unepgrid.ch",
  locales: ["en", "fr"],
  defaultLocale: "en",
  collections: { home, stories, news, pages },
  publicDir: "public",
  assets: storyAssets,
});
