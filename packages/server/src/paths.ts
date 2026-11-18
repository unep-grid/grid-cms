/** Files editors may write through the API. Everything else is read-only. */
const CONTENT =
  /^content\/[a-z0-9][a-z0-9-]*\/[a-z]{2}\/[a-z0-9][a-z0-9-]*\.md$/;
/** A story's documents: `stories/<slug>/story.json` and `views.json`. */
const STORY_DOCUMENT =
  /^stories\/(?<slug>[a-z0-9][a-z0-9-]*)\/(?<file>story|views)\.json$/;
/** A story's data files: `stories/<slug>/data/<name>.json`. */
const STORY_DATA =
  /^stories\/[a-z0-9][a-z0-9-]*\/data\/[a-z0-9][a-z0-9._-]*\.json$/;
export const MEDIA_MANIFEST = "media.json";
/** Site settings the editor writes: the home page. */
export const SITE_SETTINGS = "content/site.json";

/** Size cap of one story JSON file, bytes. Big data belongs on S3. */
export const MAX_STORY_FILE_BYTES = 2 * 1024 * 1024;

export function isWritable(path: string): boolean {
  return (
    CONTENT.test(path) ||
    path === MEDIA_MANIFEST ||
    path === SITE_SETTINGS ||
    STORY_DOCUMENT.test(path) ||
    (STORY_DATA.test(path) && !path.includes(".."))
  );
}

/** `{ slug, file }` of a story document path, else undefined. */
export function storyDocument(
  path: string,
): { slug: string; file: "story" | "views" } | undefined {
  const groups = STORY_DOCUMENT.exec(path)?.groups;
  return groups
    ? { slug: groups.slug ?? "", file: groups.file as "story" | "views" }
    : undefined;
}

export const isStoryJson = (path: string) =>
  STORY_DOCUMENT.test(path) || STORY_DATA.test(path);

/** Files the editor may read: content, stories, the manifest, public assets. */
export function isReadable(path: string): boolean {
  if (path.includes("..") || path.startsWith("/") || path.includes("\\")) {
    return false;
  }
  return isWritable(path) || /^public\/[\w./-]+$/.test(path);
}
