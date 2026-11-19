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
 * widgets read come from the published story folder. It also asks for a
 * frame of a scene (`story-snapshot`), its fallback image.
 */
const host = document.getElementById("story")!;
const status = document.getElementById("status")!;
let destroy: (() => void) | undefined;
/** The mounted story's frame grab, when the renderer offers one. */
let snapshot: ((options?: SnapshotOptions) => Promise<Blob>) | undefined;
let generation = 0;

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
  destroy?.();
  destroy = undefined;
  snapshot = undefined;
  host.replaceChildren();
  status.textContent = "";
  const locale = message.locale ?? "en";
  // The verdict, for the request it answers: `invalid` when the documents
  // do not parse (the editor refuses to save), `failed` when they do not
  // mount (a warning: this browser may lack WebGL).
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
    // Renderers before `snapshot()` simply offer no capture.
    const grab = (
      story as { snapshot?: (options?: SnapshotOptions) => Promise<Blob> }
    ).snapshot;
    snapshot = typeof grab === "function" ? grab.bind(story) : undefined;
    if (message.scene) {
      sceneElement(message.scene)?.scrollIntoView({ block: "center" });
    }
    await story.ready;
    if (current === generation) {
      window.parent.postMessage(
        { type: "story-preview-mounted", request, snapshot: Boolean(snapshot) },
        "*",
      );
    }
  } catch (error) {
    if (current === generation) {
      const reason = error instanceof Error ? error.message : String(error);
      status.textContent = reason;
      window.parent.postMessage(
        { type: "story-preview-failed", message: reason, request },
        "*",
      );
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
