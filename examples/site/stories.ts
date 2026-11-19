import {
  parseStoryDocuments,
  type StoryDocument,
  type StoryViewsDocument,
} from "@fxi/story";
import type { Entry, LoadContext } from "@fxi/gridstatic";

/**
 * Layouts the projversor story adapter renders (`STORY_LAYOUTS` of
 * `@fxi/projversor/story`). Listed here: the adapter is browser code, and
 * this file also runs in Node (build, CMS server).
 */
export const STORY_LAYOUTS = ["intro", "left", "right", "stage"] as const;

/**
 * A story page's story lives in `stories/<page key>/` (story.json,
 * views.json, data/), the key being the page's translationKey or slug: a
 * story is a page, not a separate document to pick.
 */
export function storyFolder(entry: {
  slug: string;
  data: { translationKey?: string };
}): string {
  return entry.data.translationKey ?? entry.slug;
}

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
  if ((entry.data as { type?: string }).type !== "story") {
    return undefined;
  }
  const slug = storyFolder(entry);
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
