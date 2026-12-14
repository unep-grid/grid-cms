import "@fxi/projversor/story.css";
import "./widgets.css";
import { WIDGETS } from "./widgets/registry";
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
 * widgets read come from the published story folder. It also asks for a
 * frame of a scene (`story-snapshot`), its fallback image.
 *
 * A new draft of the same story, locale and labels is applied in place
 * when the renderer offers `update()`: the sphere, its layers and the
 * scroll stay. Anything else mounts the story anew.
 */
const host = document.getElementById("story")!;
const status = document.getElementById("status")!;
let destroy: (() => void) | undefined;
/** The mounted story's in-place edit, when the renderer offers one. */
let update: ((documents: StoryDocuments) => Promise<void>) | undefined;
/** What the mounted story was mounted with: slug, locale and labels. */
let mountedKey = "";
/** The scene the editor asked for last: scrolled to only when it changes. */
let askedScene: string | undefined;
/** The mounted story's frame grab, when the renderer offers one. */
let snapshot: ((options?: SnapshotOptions) => Promise<Blob>) | undefined;
let generation = 0;

type StoryDocuments = ReturnType<typeof parseStory>;

interface SnapshotOptions {
  type?: string;
  quality?: number;
  /** Scrolled to, and taken once its view shows (layers, camera at rest). */
  scene?: string;
}

interface PreviewMessage {
  type?: string;
  slug?: string;
  story?: unknown;
  views?: unknown;
  locale?: string;
  labels?: StoryLabels;
  scene?: string;
  request?: number;
}

const sceneElement = (scene: string) =>
  host.querySelector(`[data-scene="${CSS.escape(scene)}"]`);

window.addEventListener("message", (event) => {
  const message = event.data as PreviewMessage;
  if (event.source !== window.parent) {
    return;
  }
  if (message?.type === "story-preview") {
    void show(message);
  } else if (message?.type === "story-snapshot") {
    void capture(message, event.origin);
  }
});

async function show(message: PreviewMessage): Promise<void> {
  const current = ++generation;
  const locale = message.locale ?? "en";
  // A new scene asked for is scrolled to; the same one again (the editor
  // sends it with every draft) leaves the scroll where the author is.
  const scene = message.scene !== askedScene ? message.scene : undefined;
  askedScene = message.scene;
  // The verdict, for the request it answers: `invalid` when the documents
  // do not parse (the editor refuses to save), `failed` when they do not
  // mount (a warning: this browser may lack WebGL).
  const request = message.request;
  let documents: StoryDocuments;
  try {
    documents = parseStory(message.story, message.views);
    window.parent.postMessage({ type: "story-preview-valid", request }, "*");
  } catch (error) {
    // The last valid draft stays on screen, under the reason.
    const reason = error instanceof Error ? error.message : String(error);
    status.textContent = reason;
    window.parent.postMessage(
      { type: "story-preview-invalid", message: reason, request },
      "*",
    );
    return;
  }
  status.textContent = "";
  const mounted = () =>
    window.parent.postMessage(
      { type: "story-preview-mounted", request, snapshot: Boolean(snapshot) },
      "*",
    );
  const failed = (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    status.textContent = reason;
    window.parent.postMessage(
      { type: "story-preview-failed", message: reason, request },
      "*",
    );
  };
  const key = JSON.stringify([message.slug, locale, message.labels]);
  if (update && key === mountedKey) {
    try {
      await update(documents);
      if (current === generation) {
        if (scene) {
          sceneElement(scene)?.scrollIntoView({ block: "center" });
        }
        mounted();
      }
    } catch (error) {
      // The story stays mounted: its view did not show, like a failed mount.
      if (current === generation) {
        failed(error);
      }
    }
    return;
  }
  destroy?.();
  destroy = undefined;
  update = undefined;
  snapshot = undefined;
  mountedKey = "";
  host.replaceChildren();
  try {
    const story = await mountStory(host, {
      source: documents,
      widgets: WIDGETS,
      contentUrl: new URL("/", location.href),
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
    // Renderers before `snapshot()` simply offer no capture, and those
    // before `update()` mount every draft anew.
    const offers = story as {
      snapshot?: (options?: SnapshotOptions) => Promise<Blob>;
      update?: (documents: StoryDocuments) => Promise<void>;
    };
    snapshot =
      typeof offers.snapshot === "function"
        ? offers.snapshot.bind(story)
        : undefined;
    update =
      typeof offers.update === "function"
        ? offers.update.bind(story)
        : undefined;
    mountedKey = key;
    if (message.scene) {
      sceneElement(message.scene)?.scrollIntoView({ block: "center" });
    }
    await story.ready;
    if (current === generation) {
      mounted();
    }
  } catch (error) {
    if (current === generation) {
      failed(error);
    }
  }
}

/**
 * A scene's frame, sent back to the editor: the renderer scrolls to the
 * scene and takes it once its view shows. Refused if the draft changed
 * meanwhile: the frame would not be the draft the editor holds.
 */
async function capture(message: PreviewMessage, origin: string) {
  const reply = (result: { blob?: Blob; error?: string }) =>
    window.parent.postMessage(
      { type: "story-snapshot-result", request: message.request, ...result },
      origin,
    );
  const grab = snapshot;
  if (!grab || !message.scene) {
    reply({ error: "No capture in this preview" });
    return;
  }
  const current = generation;
  try {
    const blob = await grab({
      scene: message.scene,
      type: "image/webp",
      quality: 0.9,
    });
    reply(
      current === generation
        ? { blob }
        : { error: "The story changed during the capture" },
    );
  } catch (error) {
    reply({ error: error instanceof Error ? error.message : String(error) });
  }
}

window.parent.postMessage({ type: "story-preview-ready" }, "*");
