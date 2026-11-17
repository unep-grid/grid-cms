/** Files editors may write through the API. Everything else is read-only. */
const CONTENT =
  /^content\/[a-z0-9][a-z0-9-]*\/[a-z]{2}\/[a-z0-9][a-z0-9-]*\.md$/;
export const MEDIA_MANIFEST = "media.json";

export function isWritable(path: string): boolean {
  return CONTENT.test(path) || path === MEDIA_MANIFEST;
}

/** Files the editor may read: content, the manifest and public assets. */
export function isReadable(path: string): boolean {
  if (path.includes("..") || path.startsWith("/") || path.includes("\\")) {
    return false;
  }
  return isWritable(path) || /^public\/[\w./-]+$/.test(path);
}
