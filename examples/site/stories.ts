import {
  parseStoryDocuments,
  type StoryDocument,
  type StoryViewsDocument,
} from "@fxi/story";
import type { Entry, LoadContext } from "@fxi/gridstatic";
import { z } from "zod";

/**
 * Layouts the projversor story adapter renders (`STORY_LAYOUTS` of
 * `@fxi/projversor/story`). Listed here: the adapter is browser code, and
 * this file also runs in Node (build, CMS server).
 */
export const STORY_LAYOUTS = ["intro", "left", "right", "stage"] as const;

/** Folder of a story: `stories/<slug>/` with story.json, views.json, data/. */
export const STORY_SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** Frontmatter field naming the story a page, home or story entry shows. */
export const storyField = z
  .string()
  .regex(STORY_SLUG)
  .optional()
  .meta({ widget: "story", description: "Story shown on this page" });

export interface LoadedStory {
  slug: string;
  story: StoryDocument;
  views: StoryViewsDocument;
}

/** `load` of a collection whose entries may embed a story. */
export async function loadEntryStory(
  entry: Entry,
  { read }: LoadContext,
): Promise<LoadedStory | undefined> {
  const { story: slug, type } = entry.data as { story?: string; type?: string };
  // Only a story page shows its story; a leftover field on another type
  // loads nothing.
  if (!slug || (type !== undefined && type !== "story")) {
    return undefined;
  }
  const json = async (file: string) => {
    const path = `stories/${slug}/${file}`;
    try {
      return JSON.parse(await read(path)) as unknown;
    } catch (error) {
      throw new Error(`${path}: ${(error as Error).message}`);
    }
  };
  const [story, views] = await Promise.all([
    json("story.json"),
    json("views.json"),
  ]);
  return {
    slug,
    ...parseStoryDocuments(story, views, { layouts: STORY_LAYOUTS }),
  };
}

export const loadedStory = (entry: Entry): LoadedStory | undefined =>
  entry.extra as LoadedStory | undefined;

/** Story folders of the published entries: the only ones that ship. */
export function storyAssets(entries: Entry[]): string[] {
  return entries.flatMap((entry) => {
    const story = loadedStory(entry);
    return story ? [`stories/${story.slug}`] : [];
  });
}
