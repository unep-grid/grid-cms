import "@fxi/projversor/story.css";
import {
  mountStory,
  parseStory,
  type StoryLabels,
} from "@fxi/projversor/story";
import { resolveLocalizedText, type LocalizedText } from "@fxi/story";

/**
 * Live preview of an unsaved story, for the editor. Served by the site, on
 * the site's origin: the editor's session never reaches it. The editor posts
 * `{ type: "story-preview", slug, story, views, locale, labels }`; files the
 * widgets read come from the published story folder.
 */
const host = document.getElementById("story")!;
const status = document.getElementById("status")!;
let destroy: (() => void) | undefined;
let generation = 0;

window.addEventListener("message", async (event) => {
  const message = event.data as {
    type?: string;
    slug?: string;
    story?: unknown;
    views?: unknown;
    locale?: string;
    labels?: StoryLabels;
    scene?: string;
    request?: number;
  };
  if (event.source !== window.parent || message?.type !== "story-preview") {
    return;
  }
  const current = ++generation;
  destroy?.();
  destroy = undefined;
  host.replaceChildren();
  status.textContent = "";
  const locale = message.locale ?? "en";
  // The verdict, for the request it answers: `invalid` when the documents
  // do not parse (the editor refuses to save), `failed` when they do not
  // mount (a warning: the renderer checks views when it mounts them, and
  // this browser may lack WebGL).
  const request = message.request;
  let documents: ReturnType<typeof parseStory>;
  try {
    documents = parseStory(message.story, message.views);
    window.parent.postMessage({ type: "story-preview-valid", request }, "*");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    status.textContent = reason;
    window.parent.postMessage(
      { type: "story-preview-invalid", message: reason, request },
      "*",
    );
    return;
  }
  try {
    const story = await mountStory(host, {
      source: documents,
      contentUrl: new URL(`/stories/${message.slug}/`, location.href),
      t: {
        locale,
        text: (value: LocalizedText) =>
          resolveLocalizedText(value, locale, documents.story.defaultLocale),
      },
      labels: message.labels!,
    });
    if (current !== generation) {
      story.destroy();
      return;
    }
    destroy = story.destroy;
    if (message.scene) {
      host
        .querySelector(`[data-scene="${CSS.escape(message.scene)}"]`)
        ?.scrollIntoView({ block: "center" });
    }
    await story.ready;
  } catch (error) {
    if (current === generation) {
      const reason = error instanceof Error ? error.message : String(error);
      status.textContent = reason;
      // A view the renderer refuses, or no WebGL: a warning, not a block.
      window.parent.postMessage(
        { type: "story-preview-failed", message: reason, request },
        "*",
      );
    }
  }
});

window.parent.postMessage({ type: "story-preview-ready" }, "*");
