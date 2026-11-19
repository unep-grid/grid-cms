import { z } from "zod";

/**
 * Hosts an embed page may frame. Anything else is refused at build: an
 * editor cannot put an arbitrary site inside ours.
 */
export const EMBED_HOSTS = [
  "app.mapx.org",
  "story.unepgrid.ch",
  "fxi.github.io",
] as const;

export function isAllowedEmbed(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (EMBED_HOSTS as readonly string[]).includes(url.hostname)
    );
  } catch {
    return false;
  }
}

export const embedUrlField = z.string().optional();

/** A redirect target: a path on this site, or an https address. */
export { isRedirectTarget } from "@fxi/gridstatic";
