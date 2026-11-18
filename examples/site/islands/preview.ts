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
  try {
    const documents = parseStory(message.story, message.views);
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
      status.textContent =
        error instanceof Error ? error.message : String(error);
    }
  }
});

window.parent.postMessage({ type: "story-preview-ready" }, "*");
