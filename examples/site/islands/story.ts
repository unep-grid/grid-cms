import "@fxi/projversor/story.css";
import "./widgets.css";
import { WIDGETS } from "./widgets/registry";
import { mountStory, type StoryLabels } from "@fxi/projversor/story";
import { resolveLocalizedText, type LocalizedText } from "@fxi/story";

/**
 * Turns a static story section into the live one. The static HTML hides
 * once the story mounts (WebGL ready), and comes back if the first view
 * fails: the visitor always has something to read.
 */
export async function mount(section: HTMLElement): Promise<void> {
  const fallback = section.querySelector<HTMLElement>(".story-static");
  const src = section.dataset.src;
  if (!src) {
    return;
  }
  const locale = section.dataset.locale ?? document.documentElement.lang;
  const labels = JSON.parse(section.dataset.labels ?? "{}") as StoryLabels;
  const host = document.createElement("div");
  host.className = "story-live";
  section.prepend(host);
  const restore = (error: unknown) => {
    console.error(error);
    host.remove();
    if (fallback) {
      fallback.hidden = false;
    }
    section.classList.remove("is-live");
  };
  try {
    const story = await mountStory(host, {
      source: new URL(src, location.href),
      widgets: WIDGETS,
      contentUrl: new URL("/", location.href),
      t: {
        locale,
        text: (value: LocalizedText) =>
          resolveLocalizedText(value, locale, "en"),
      },
      labels,
      deepLink: true,
    });
    if (fallback) {
      fallback.hidden = true;
    }
    section.classList.add("is-live");
    story.ready.catch((error: unknown) => {
      story.destroy();
      restore(error);
    });
  } catch (error) {
    restore(error);
  }
}
