import {
  parseStoryDocuments,
  sceneNumbers,
  type LocalizedText,
  type StoryBlock,
  type StoryCopyBlock,
  type StoryDocument,
  type StoryScene,
  type StoryViewBlock,
  type StoryViewsDocument,
} from "@fxi/story";
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CircleAlert,
  CircleCheck,
  Eye,
  EyeOff,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/common";
import { MediaPicker } from "@/components/MediaPicker";
import { Button } from "@/components/ui/button";
import { Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/overlays";
import { ApiError, api, type CommitAction, type RepoFile } from "@/lib/api";
import { site } from "@/lib/content";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { setNavigationGuard } from "@/lib/router";
import { useRepo } from "@/lib/store";
import { uploadFile } from "@/lib/upload";
import { cn } from "@/lib/utils";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Labels of the live story in the preview frame (the site's own strings). */
const PREVIEW_LABELS: Record<string, unknown> = {
  en: {
    loading: "Loading the map…",
    scroll: "Scroll",
    steps: { first: "First", previous: "Previous", next: "Next", last: "Last" },
    key: "Key",
    timeline: "Timeline",
    method: "Methodology & sources",
  },
  fr: {
    loading: "Chargement de la carte…",
    scroll: "Défiler",
    steps: {
      first: "Première",
      previous: "Précédente",
      next: "Suivante",
      last: "Dernière",
    },
    key: "Légende",
    timeline: "Chronologie",
    method: "Méthodologie et sources",
  },
};

function firstCopy(scene: StoryScene): StoryCopyBlock | undefined {
  return scene.blocks.find((b): b is StoryCopyBlock => b.type === "copy");
}

function firstView(scene: StoryScene): StoryViewBlock | undefined {
  return scene.blocks.find((b): b is StoryViewBlock => b.type === "view");
}

/**
 * The languages the story is edited in. Inside a page, they are the page's
 * translations and the locale tab picks the one being edited (`active`);
 * on its own, every site language side by side.
 */
interface LocaleScope {
  locales: string[];
  active?: string;
  /** The story's default language: shown as a reference when translating. */
  reference: string;
}

const LocaleScopeContext = createContext<LocaleScope>({
  locales: site.locales,
  reference: site.defaultLocale,
});

/** Locales a localized text lacks, among the given ones. */
function missing(text: LocalizedText | undefined, locales: string[]): string[] {
  return text ? locales.filter((locale) => !text[locale]?.trim()) : [];
}

/** Warnings an editor should see before publishing. */
function qualityChecks(
  story: StoryDocument,
  locales: string[],
  t: (key: MessageKey, values?: Record<string, string>) => string,
): string[] {
  const warnings: string[] = [];
  const check = (where: string, text: LocalizedText | undefined) => {
    for (const locale of missing(text, locales)) {
      warnings.push(
        t("story.missingLocale", { where, locale: locale.toUpperCase() }),
      );
    }
  };
  check("title", story.title);
  for (const scene of story.scenes) {
    check(scene.id, scene.name);
    const copy = firstCopy(scene);
    if (copy) {
      check(`${scene.id} · heading`, copy.heading);
      check(`${scene.id} · text`, copy.text);
    }
    const view = firstView(scene);
    if (view && !view.poster) {
      warnings.push(t("story.missingPoster", { scene: scene.id }));
    }
  }
  return warnings;
}

/**
 * A localized field. Inside a page: the language of the locale tab only,
 * with the default language's text under it while translating. On its own:
 * every language side by side.
 */
function LocalizedFields({
  id,
  label,
  value,
  multiline,
  onChange,
}: {
  id: string;
  label: string;
  value: LocalizedText | undefined;
  multiline?: boolean;
  onChange: (value: LocalizedText) => void;
}) {
  const { locales, active, reference } = useContext(LocaleScopeContext);
  const single = active !== undefined;
  const shown = single ? [active] : locales;
  const referenceText =
    single && active !== reference ? value?.[reference]?.trim() : undefined;
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-[13px] font-medium">{label}</legend>
      <div className={cn("grid gap-2", !single && "md:grid-cols-2")}>
        {shown.map((locale) => {
          const inputId = `${id}-${locale}`;
          const common = {
            id: inputId,
            lang: locale,
            value: value?.[locale] ?? "",
            "aria-label": `${label} (${locale.toUpperCase()})`,
            "aria-describedby": referenceText ? `${id}-reference` : undefined,
          };
          const change = (text: string) => {
            // The story's default language must stay a string, even empty:
            // a text in another language alone does not parse.
            const next = {
              [reference]: value?.[reference] ?? "",
              ...value,
              [locale]: text,
            };
            if (!text && locale !== reference) {
              delete next[locale];
            }
            onChange(next);
          };
          return (
            <div key={locale} className="relative">
              {!single && (
                <span className="pointer-events-none absolute right-2 top-2 text-[10px] font-semibold uppercase text-muted-foreground">
                  {locale}
                </span>
              )}
              {multiline ? (
                <Textarea
                  {...common}
                  rows={6}
                  className={cn(!single && "pr-8")}
                  onChange={(event) => change(event.target.value)}
                />
              ) : (
                <Input
                  {...common}
                  className={cn(!single && "pr-8")}
                  onChange={(event) => change(event.target.value)}
                />
              )}
            </div>
          );
        })}
      </div>
      {referenceText && (
        <p
          id={`${id}-reference`}
          lang={reference}
          className="line-clamp-3 border-l-2 pl-2 text-xs text-muted-foreground"
        >
          <span className="font-medium">{reference.toUpperCase()}</span>{" "}
          {referenceText}
        </p>
      )}
    </fieldset>
  );
}

/** An on/off setting: a switch, its label and what it does. */
function SwitchRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium cursor-pointer">
          {label}
        </label>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-hint`}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          checked ? "bg-foreground" : "bg-input",
        )}
      >
        <span
          className={cn(
            "pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}

function SceneForm({
  scene,
  story,
  views,
  layouts,
  onChange,
  capture,
}: {
  scene: StoryScene;
  story: StoryDocument;
  views: StoryViewsDocument | undefined;
  layouts: string[];
  onChange: (scene: StoryScene) => void;
  /**
   * Take the scene's frame from the live preview, upload it, and make it
   * the scene's fallback image. Absent when the preview cannot.
   */
  capture?: (sceneId: string) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [picking, setPicking] = useState(false);
  const [capturing, setCapturing] = useState(false);
  // The language being edited: the page's locale tab, else the interface's.
  const { active, reference } = useContext(LocaleScopeContext);
  const editLocale = active ?? locale;
  const [sceneJson, setSceneJson] = useState(() => json(scene));
  useEffect(() => setSceneJson(json(scene)), [scene]);

  const copy = firstCopy(scene);
  const view = firstView(scene);
  const others = scene.blocks.filter(
    (block) => block !== copy && block !== view,
  );

  const setBlock = <B extends StoryBlock>(
    block: B | undefined,
    change: Partial<B>,
    make: () => B,
  ) => {
    const current = block ?? make();
    const next = { ...current, ...change } as B;
    onChange({
      ...scene,
      blocks: block
        ? scene.blocks.map((b) => (b === block ? next : b))
        : [...scene.blocks, next],
    });
  };
  const setCopy = (change: Partial<StoryCopyBlock>) =>
    setBlock(copy, change, () => ({
      id: `${scene.id}-copy`,
      type: "copy",
      slot: "copy",
      heading: {},
    }));
  const setView = (change: Partial<StoryViewBlock>) =>
    setBlock(view, change, () => ({
      id: `${scene.id}-view`,
      type: "view",
      slot: "stage",
      view: views?.views?.[0]?.id ?? "",
      presentation: "background",
    }));

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="scene-layout">{t("story.layout")}</Label>
          <NativeSelect
            id="scene-layout"
            value={scene.layout}
            onChange={(event) =>
              onChange({ ...scene, layout: event.target.value })
            }
          >
            {[...new Set([scene.layout, ...layouts])].map((layout) => (
              <option key={layout} value={layout}>
                {layout}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="scene-theme">{t("story.theme")}</Label>
          <NativeSelect
            id="scene-theme"
            value={scene.theme}
            onChange={(event) =>
              onChange({ ...scene, theme: event.target.value })
            }
          >
            {Object.keys(story.themes).map((theme) => (
              <option key={theme} value={theme}>
                {theme}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <SwitchRow
        id="scene-prelude"
        label={t("story.prelude")}
        hint={t("story.preludeHint")}
        checked={scene.role === "prelude"}
        onChange={(checked) => {
          const { role: _role, ...rest } = scene;
          onChange(checked ? { ...rest, role: "prelude" } : rest);
        }}
      />

      <LocalizedFields
        id="scene-name"
        label={t("story.name")}
        value={scene.name}
        onChange={(name) => onChange({ ...scene, name })}
      />

      <section className="grid gap-3 rounded-lg border p-4">
        <h3 className="text-sm font-semibold">{t("story.copy")}</h3>
        <LocalizedFields
          id="copy-label"
          label={t("story.label")}
          value={copy?.label}
          onChange={(label) => setCopy({ label })}
        />
        <LocalizedFields
          id="copy-heading"
          label={t("story.heading")}
          value={copy?.heading}
          onChange={(heading) => setCopy({ heading })}
        />
        <LocalizedFields
          id="copy-text"
          label={t("story.body")}
          value={copy?.text}
          multiline
          onChange={(text) => setCopy({ text })}
        />
      </section>

      <section className="grid gap-3 rounded-lg border p-4">
        <h3 className="text-sm font-semibold">{t("story.view")}</h3>
        <NativeSelect
          aria-label={t("story.view")}
          value={view?.view ?? ""}
          onChange={(event) => {
            if (!event.target.value) {
              onChange({
                ...scene,
                blocks: scene.blocks.filter((b) => b !== view),
              });
            } else {
              setView({ view: event.target.value });
            }
          }}
        >
          <option value="">{t("story.noView")}</option>
          {views?.views?.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.id} · {candidate.type}
            </option>
          ))}
        </NativeSelect>
        {view && (
          <>
            <div className="flex items-center gap-3">
              {view.poster ? (
                <img
                  src={view.poster}
                  alt=""
                  className="h-16 w-28 rounded-md border object-cover"
                />
              ) : (
                <span className="grid h-16 w-28 place-items-center rounded-md border border-dashed text-[11px] text-muted-foreground">
                  {t("story.poster")}
                </span>
              )}
              <div className="grid gap-1">
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPicking(true)}
                  >
                    {t("story.poster")}
                  </Button>
                  {capture && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={capturing}
                      onClick={async () => {
                        setCapturing(true);
                        try {
                          await capture(scene.id);
                          toast.success(t("story.captured"));
                        } catch (error) {
                          toast.error(t("story.captureFailed"), {
                            description:
                              error instanceof Error
                                ? error.message
                                : String(error),
                          });
                        } finally {
                          setCapturing(false);
                        }
                      }}
                    >
                      <Camera />
                      {capturing ? t("story.capturing") : t("story.capture")}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("story.posterHint")}
                </p>
              </div>
            </div>
            <LocalizedFields
              id="view-alt"
              label={t("story.alt")}
              value={view.alt}
              onChange={(alt) => setView({ alt })}
            />
            <LocalizedFields
              id="view-caption"
              label={t("story.caption")}
              value={view.caption}
              onChange={(caption) => setView({ caption })}
            />
            <MediaPicker
              open={picking}
              onOpenChange={setPicking}
              locale={editLocale}
              imagesOnly
              onPick={(entry, alt) =>
                setView({
                  poster: entry.src,
                  alt: alt
                    ? {
                        [reference]: view.alt?.[reference] ?? "",
                        ...view.alt,
                        [editLocale]: alt,
                      }
                    : view.alt,
                })
              }
            />
          </>
        )}
      </section>

      <details className="rounded-lg border p-4">
        <summary className="cursor-pointer text-sm">
          {t("story.otherBlocks", { count: String(others.length) })}
        </summary>
        <div className="mt-3 grid gap-2">
          <Label htmlFor="scene-json">{t("story.sceneJson")}</Label>
          <Textarea
            id="scene-json"
            rows={14}
            className="font-mono text-xs"
            spellCheck={false}
            value={sceneJson}
            onChange={(event) => setSceneJson(event.target.value)}
          />
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                try {
                  onChange(JSON.parse(sceneJson) as StoryScene);
                } catch (error) {
                  toast.error(t("story.invalidJson"), {
                    description: (error as Error).message,
                  });
                }
              }}
            >
              {t("story.apply")}
            </Button>
          </div>
        </div>
      </details>
    </div>
  );
}

/** Asks the live preview for a frame of a scene. */
interface PreviewHandle {
  capture(sceneId: string): Promise<Blob>;
}

/**
 * The real story in the site's preview page, on the site's origin: the
 * editor posts the draft, the page mounts it. No cookie of the editor
 * reaches it.
 */
function StoryPreview({
  slug,
  story,
  views,
  scene,
  locale: fixedLocale,
  onVerdict,
  onCapture,
  handle,
}: {
  slug: string;
  story: StoryDocument;
  views: StoryViewsDocument | undefined;
  scene?: string;
  /** Inside a page: the locale tab sets the language, no switch here. */
  locale?: string;
  /**
   * The renderer's verdict on the draft: `invalid` when it does not parse
   * (blocks saving), `failed` when it does not mount (a warning: it may be
   * this browser, e.g. no WebGL).
   */
  onVerdict?: (verdict: { invalid?: string; failed?: string }) => void;
  /** Whether the mounted story can hand a frame (its renderer offers it). */
  onCapture?: (available: boolean) => void;
  handle?: React.RefObject<PreviewHandle | null>;
}) {
  const { t, locale } = useI18n();
  const { status } = useRepo();
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const siteUrl = status?.siteUrl;
  const [ownLocale, setPreviewLocale] = useState(
    site.locales.includes(locale) ? locale : site.defaultLocale,
  );
  const previewLocale = fixedLocale ?? ownLocale;

  const verdict = useRef(onVerdict);
  verdict.current = onVerdict;
  const capability = useRef(onCapture);
  capability.current = onCapture;
  // Frames asked for, by request: answered by `story-snapshot-result`.
  const captures = useRef(
    new Map<
      number,
      { resolve: (blob: Blob) => void; reject: (error: Error) => void }
    >(),
  );
  const captureSeq = useRef(0);
  // The draft the frame should be judging: set as soon as an input changes,
  // so a verdict on an older draft (or locale) is ignored.
  const request = useRef(0);
  const siteOrigin = siteUrl ? new URL(siteUrl).origin : undefined;
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== siteOrigin
      ) {
        return;
      }
      const data = event.data as {
        type?: string;
        message?: unknown;
        request?: unknown;
        snapshot?: unknown;
        blob?: unknown;
        error?: unknown;
      };
      if (data?.type === "story-preview-ready") {
        setReady(true);
        return;
      }
      if (data?.type === "story-snapshot-result") {
        const pending = captures.current.get(Number(data.request));
        captures.current.delete(Number(data.request));
        if (data.blob instanceof Blob) {
          pending?.resolve(data.blob);
        } else {
          pending?.reject(new Error(String(data.error ?? "No image")));
        }
        return;
      }
      if (data?.request !== request.current) {
        return;
      }
      if (data.type === "story-preview-valid") {
        verdict.current?.({});
      } else if (data?.type === "story-preview-invalid") {
        verdict.current?.({ invalid: String(data.message ?? "") });
      } else if (data?.type === "story-preview-failed") {
        verdict.current?.({ failed: String(data.message ?? "") });
      } else if (data?.type === "story-preview-mounted") {
        capability.current?.(data.snapshot === true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [siteOrigin]);

  useEffect(() => {
    const pending = captures.current;
    return () => {
      capability.current?.(false);
      for (const { reject } of pending.values()) {
        reject(new Error("The preview closed"));
      }
      pending.clear();
    };
  }, []);

  useImperativeHandle(
    handle,
    () => ({
      capture: (sceneId) =>
        new Promise<Blob>((resolve, reject) => {
          const target = frame.current?.contentWindow;
          if (!target || !siteOrigin) {
            reject(new Error("The preview is not open"));
            return;
          }
          const id = ++captureSeq.current;
          const timer = window.setTimeout(() => {
            captures.current.delete(id);
            reject(new Error("The preview did not answer"));
          }, 30_000);
          captures.current.set(id, {
            resolve: (blob) => {
              window.clearTimeout(timer);
              resolve(blob);
            },
            reject: (error) => {
              window.clearTimeout(timer);
              reject(error);
            },
          });
          target.postMessage(
            { type: "story-snapshot", scene: sceneId, request: id },
            siteOrigin,
          );
        }),
    }),
    [siteOrigin],
  );

  useEffect(() => {
    if (!ready || !views || !siteUrl) {
      return;
    }
    const id = ++request.current;
    const timer = window.setTimeout(() => {
      frame.current?.contentWindow?.postMessage(
        {
          type: "story-preview",
          request: id,
          slug,
          story,
          views,
          locale: previewLocale,
          labels: PREVIEW_LABELS[previewLocale] ?? PREVIEW_LABELS.en,
          scene,
        },
        new URL(siteUrl).origin,
      );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [ready, slug, story, views, scene, previewLocale, siteUrl]);

  if (!siteUrl) {
    return null;
  }
  return (
    <section className="flex h-full min-h-[560px] flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{t("story.preview")}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {t("story.previewNote")}
          </p>
        </div>
        {!fixedLocale && (
          <div className="flex rounded-md border p-0.5">
            {site.locales.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setPreviewLocale(code)}
                aria-pressed={previewLocale === code}
                className={cn(
                  "rounded px-2 py-0.5 text-xs font-medium text-muted-foreground cursor-pointer",
                  previewLocale === code && "bg-secondary text-foreground",
                )}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        )}
      </div>
      <iframe
        ref={frame}
        title={t("story.preview")}
        src={`${siteUrl}/__preview/story.html`}
        // Another origin than the editor: scripts run, the session does not reach them.
        sandbox="allow-scripts allow-same-origin"
        className="h-full min-h-[520px] w-full flex-1 bg-black"
      />
    </section>
  );
}

/** A new story: one prelude scene on the globe, in the default locale. */
function skeleton(
  title: string,
  layouts: readonly string[],
): { story: StoryDocument; views: StoryViewsDocument } {
  const theme = {
    background: "#030409",
    foreground: "#f2f1ee",
    muted: "#8b8f9c",
    accent: "#7fd4ff",
    accentSoft: "rgba(127, 212, 255, 0.18)",
    surface: "rgba(3, 4, 9, 0.72)",
  };
  return {
    story: {
      schemaVersion: 1,
      defaultLocale: site.defaultLocale,
      title: { [site.defaultLocale]: title },
      themes: { default: theme },
      scenes: [
        {
          id: "intro",
          role: "prelude",
          name: { [site.defaultLocale]: "Intro" },
          theme: "default",
          layout: layouts.includes("left") ? "left" : (layouts[0] ?? "left"),
          blocks: [
            {
              id: "intro-view",
              type: "view",
              slot: "stage",
              view: "globe",
              presentation: "background",
            },
            {
              id: "intro-copy",
              type: "copy",
              slot: "copy",
              heading: { [site.defaultLocale]: title },
            },
          ],
        },
      ],
    },
    views: {
      schemaVersion: 1,
      views: [{ id: "globe", type: "projversor", config: { preset: "globe" } }],
    },
  };
}

/** A create or an update: what saving a story writes. */
export type WriteAction = Extract<CommitAction, { content: string }>;

/** What a page's editor needs from the story it holds. */
export interface StoryState {
  /** Story or views edited since the last load. */
  dirty: boolean;
  /** Why the story cannot be saved, if it cannot. */
  error?: string;
  /** Loaded, and holding a story: only then can the page be saved. */
  ready?: boolean;
}

/** Lets a page's editor save the story in its own commit. */
export interface StoryHandle {
  /**
   * Create or update actions for story.json and views.json, the page
   * titles written into the story's title. Empty when nothing changed.
   */
  actions: (titles: Record<string, string>) => WriteAction[];
}

export function StoryEditor({
  slug,
  embedded = false,
  preview: previewProp,
  reload = 0,
  title: pageTitle,
  locale: activeLocale,
  locales: pageLocales,
  titles,
  onState,
  handle,
}: {
  slug: string;
  /**
   * Inside a page's editor: no header, no save button. The page saves the
   * story (`handle`), shows the preview toggle (`preview`), and guards
   * unsaved work (`onState`). A missing story starts from a skeleton.
   */
  embedded?: boolean;
  preview?: boolean;
  /** Bumped by the page after a save or a conflict: reload the files. */
  reload?: number;
  onState?: (state: StoryState) => void;
  handle?: React.RefObject<StoryHandle | null>;
  /** The page title: the heading of a new story. */
  title?: string;
  /**
   * The page's locale tab and translations: fields show that language
   * only, and checks count those languages. Without them, every site
   * language side by side.
   */
  locale?: string;
  locales?: string[];
  /** The page titles being edited, by locale: the story's title on save. */
  titles?: Record<string, string>;
}) {
  const { t, locale } = useI18n();
  const { storyLayouts, watchBuild } = useRepo();
  const [loading, setLoading] = useState(true);
  const [storyFile, setStoryFile] = useState<RepoFile>();
  const [viewsFile, setViewsFile] = useState<RepoFile>();
  const [dataFiles, setDataFiles] = useState<RepoFile[]>([]);
  const [story, setStory] = useState<StoryDocument>();
  const [viewsText, setViewsText] = useState("");
  const [selected, setSelected] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ownPreview, setPreview] = useState(() => window.innerWidth >= 1400);
  const preview = embedded ? Boolean(previewProp) : ownPreview;
  const [dataPath, setDataPath] = useState<string>();
  const [dataText, setDataText] = useState("");
  const [newFile, setNewFile] = useState("");

  const [loadError, setLoadError] = useState<string>();
  // Edits since load (`rev`), the edit the files hold (`cleanRev`), and the
  // edit the last save sent (`submittedRev`): a reload after a save keeps
  // what was typed while it ran.
  const rev = useRef(0);
  const cleanRev = useRef(0);
  const submittedRev = useRef(0);
  const lastReload = useRef(reload);

  const base = `stories/${slug}`;
  /**
   * `initial` replaces the documents; `saved` (our story was committed) and
   * `data` (a data file was) refresh the files and keep newer edits.
   */
  const load = async (mode: "initial" | "saved" | "data") => {
    setLoading(mode === "initial");
    // Only a 404 means "no story yet": any other failure must not pass for
    // an empty story that a save would then create.
    const missing = (error: unknown) => {
      if (error instanceof ApiError && error.status === 404) {
        return undefined;
      }
      throw error;
    };
    let results: [RepoFile | undefined, RepoFile | undefined, RepoFile[]];
    try {
      results = await Promise.all([
        api.file(`${base}/story.json`).catch(missing),
        api.file(`${base}/views.json`).catch(missing),
        api.files(base).then(
          ({ files }) => files,
          (error: unknown) => missing(error) ?? [],
        ),
      ]);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
      setLoading(false);
      return;
    }
    const [storyResult, viewsResult, listed] = results;
    setLoadError(undefined);
    setStoryFile(storyResult);
    setViewsFile(viewsResult);
    setDataFiles(
      listed.filter((file) => file.path.startsWith(`${base}/data/`)),
    );
    if (mode === "saved") {
      cleanRev.current = submittedRev.current;
    }
    if (mode !== "initial" && rev.current !== cleanRev.current) {
      // Typed since: keep it, now based on the files just read.
      setLoading(false);
      return;
    }
    // A new story page: its story exists only in memory until the page is
    // saved, and saving it creates both files.
    const fresh =
      embedded && !storyResult
        ? skeleton(pageTitle || slug, storyLayouts)
        : undefined;
    setStory(
      storyResult
        ? (JSON.parse(storyResult.content) as StoryDocument)
        : fresh?.story,
    );
    setViewsText(viewsResult?.content ?? (fresh ? json(fresh.views) : ""));
    rev.current = cleanRev.current + (fresh ? 1 : 0);
    setDirty(Boolean(fresh));
    setLoading(false);
  };
  useEffect(() => {
    const saved = reload !== lastReload.current;
    lastReload.current = reload;
    void load(saved ? "saved" : "initial");
  }, [slug, reload]);

  useEffect(() => {
    // Embedded, the page's editor guards unsaved work for both.
    if (!dirty || embedded) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    setNavigationGuard(() => window.confirm(t("editor.leave")));
    return () => {
      window.removeEventListener("beforeunload", warn);
      setNavigationGuard(undefined);
    };
  }, [dirty, t]);

  const views = useMemo(() => {
    try {
      return JSON.parse(viewsText) as StoryViewsDocument;
    } catch {
      return undefined;
    }
  }, [viewsText]);

  // The renderer's own checks, from the live preview (views, layers,
  // presets): only known while the preview is shown.
  const [renderer, setRenderer] = useState<{
    invalid?: string;
    failed?: string;
  }>({});
  useEffect(() => {
    if (!preview) {
      setRenderer({});
    }
  }, [preview]);
  // A scene's fallback image, taken from the live preview and uploaded to
  // the media library like any image.
  const previewHandle = useRef<PreviewHandle>(null);
  const [canCapture, setCanCapture] = useState(false);
  const captureScene = async (sceneId: string) => {
    const preview = previewHandle.current;
    if (!preview) {
      throw new Error(t("story.captureNoPreview"));
    }
    const blob = await preview.capture(sceneId);
    const type = blob.type || "image/png";
    const extension = type === "image/webp" ? "webp" : "png";
    const { entry } = await uploadFile(
      new File([blob], `${slug}-${sceneId}.${extension}`, { type }),
    );
    // On the story as it is now: edits made during the upload stay.
    let applied = false;
    setStory((current) => {
      if (!current) {
        return current;
      }
      const scenes = current.scenes.map((item) => {
        const view = item.id === sceneId ? firstView(item) : undefined;
        if (!view) {
          return item;
        }
        applied = true;
        return {
          ...item,
          blocks: item.blocks.map((block) =>
            block === view ? { ...view, poster: entry.src } : block,
          ),
        };
      });
      return applied ? { ...current, scenes } : current;
    });
    markEdited();
  };
  const validation = useMemo(() => {
    if (!story) {
      return undefined;
    }
    if (!views) {
      return t("story.invalidJson") + " · views.json";
    }
    try {
      parseStoryDocuments(story, views, { layouts: storyLayouts });
    } catch (error) {
      return (error as Error).message;
    }
    return renderer.invalid;
  }, [story, views, storyLayouts, renderer.invalid, t]);
  const scopeLocales = (pageLocales ?? site.locales).join(",");
  const scope = useMemo<LocaleScope>(
    () => ({
      locales: scopeLocales.split(",").filter(Boolean),
      active: activeLocale,
      reference: story?.defaultLocale ?? site.defaultLocale,
    }),
    [scopeLocales, activeLocale, story?.defaultLocale],
  );
  // The story as it will be saved: its title follows the page titles.
  const titlesKey = JSON.stringify(titles ?? {});
  const merged = useMemo(
    () =>
      story && titles
        ? { ...story, title: { ...story.title, ...titles } }
        : story,
    // By value: the page hands a new object on every keystroke.
    [story, titlesKey],
  );
  const warnings = useMemo(
    () => [
      ...(renderer.failed
        ? [t("story.previewFailed", { reason: renderer.failed })]
        : []),
      ...(merged ? qualityChecks(merged, scope.locales, t) : []),
    ],
    [merged, scope.locales, renderer.failed, t],
  );

  const markEdited = () => {
    rev.current += 1;
    setDirty(true);
  };
  const edit = (next: StoryDocument) => {
    setStory(next);
    markEdited();
  };
  const setScene = (index: number, scene: StoryScene) =>
    story &&
    edit({
      ...story,
      scenes: story.scenes.map((s, i) => (i === index ? scene : s)),
    });
  const moveScene = (index: number, by: -1 | 1) => {
    if (!story) {
      return;
    }
    const scenes = [...story.scenes];
    const [scene] = scenes.splice(index, 1);
    if (!scene) {
      return;
    }
    scenes.splice(index + by, 0, scene);
    edit({ ...story, scenes });
    setSelected(index + by);
  };
  const addScene = () => {
    if (!story) {
      return;
    }
    const ids = new Set(story.scenes.map((scene) => scene.id));
    let n = story.scenes.length + 1;
    while (ids.has(`scene-${n}`)) {
      n += 1;
    }
    const id = `scene-${n}`;
    const scene: StoryScene = {
      id,
      name: { [story.defaultLocale]: `Scene ${n}` },
      theme: Object.keys(story.themes)[0] ?? "default",
      layout:
        storyLayouts.find((layout) => layout !== "intro") ??
        storyLayouts[0] ??
        "left",
      blocks: [
        {
          id: `${id}-copy`,
          type: "copy",
          slot: "copy",
          heading: { [story.defaultLocale]: `Scene ${n}` },
        },
      ],
    };
    edit({ ...story, scenes: [...story.scenes, scene] });
    setSelected(story.scenes.length);
  };
  const removeScene = (index: number) => {
    if (!story || story.scenes.length <= 1) {
      return;
    }
    edit({ ...story, scenes: story.scenes.filter((_, i) => i !== index) });
    setSelected(Math.max(0, index - 1));
  };

  const commit = async (
    message: string,
    actions: CommitAction[],
    mode: "initial" | "saved" | "data",
  ) => {
    setSaving(true);
    try {
      const result = await api.commit(message, actions);
      toast.success(t("editor.saved"), { description: result.message });
      watchBuild(result.id);
      await load(mode);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        toast.error(t("editor.conflict.title"), {
          description: error.body.paths?.join(", "),
        });
      } else {
        toast.error(error instanceof Error ? error.message : String(error));
      }
    } finally {
      setSaving(false);
    }
  };

  const documentActions = (titles?: Record<string, string>) => {
    if (!story || !views || validation) {
      return [];
    }
    submittedRev.current = rev.current;
    const actions: WriteAction[] = [];
    const storyContent = json(
      titles ? { ...story, title: { ...story.title, ...titles } } : story,
    );
    if (storyContent !== storyFile?.content) {
      actions.push(
        storyFile?.commit
          ? {
              action: "update",
              path: `${base}/story.json`,
              content: storyContent,
              lastCommitId: storyFile.commit.id,
            }
          : {
              action: "create",
              path: `${base}/story.json`,
              content: storyContent,
            },
      );
    }
    if (viewsText !== viewsFile?.content) {
      actions.push(
        viewsFile?.commit
          ? {
              action: "update",
              path: `${base}/views.json`,
              content: viewsText,
              lastCommitId: viewsFile.commit.id,
            }
          : {
              action: "create",
              path: `${base}/views.json`,
              content: viewsText,
            },
      );
    }
    return actions;
  };

  const save = () => {
    const actions = documentActions();
    if (actions.length > 0) {
      void commit(`story(${slug}): update`, actions, "saved");
    }
  };

  useEffect(() => {
    onState?.({
      dirty,
      error: loadError ?? validation,
      ready: !loading && !loadError && Boolean(story),
    });
  }, [onState, dirty, validation, loadError, loading, story]);

  // Read at save time: always the current documents.
  const actionsRef = useRef(documentActions);
  actionsRef.current = documentActions;
  useImperativeHandle(
    handle,
    () => ({ actions: (titles) => actionsRef.current(titles) }),
    [],
  );

  const createStory = () => {
    const fresh = skeleton(slug, storyLayouts);
    void commit(
      `story(${slug}): create`,
      [
        {
          action: "create",
          path: `${base}/story.json`,
          content: json(fresh.story),
        },
        {
          action: "create",
          path: `${base}/views.json`,
          content: json(fresh.views),
        },
      ],
      "initial",
    );
  };

  const numbers = story
    ? sceneNumbers(story)
    : new Map<string, number | null>();
  const scene = story?.scenes[selected];
  const title = story
    ? (story.title[locale] ?? story.title[story.defaultLocale] ?? slug)
    : slug;
  const crumbs = [
    { label: t("nav.content") },
    { label: t("story.title") },
    { label: slug },
  ];

  if (loading) {
    return (
      <p className="p-8 text-sm text-muted-foreground">{t("common.loading")}</p>
    );
  }
  if (!story) {
    return (
      <Page>
        <PageHeader
          crumbs={crumbs}
          title={slug}
          subtitle={t("story.notFound")}
        />
        <Button onClick={createStory} disabled={saving}>
          <Plus />
          {t("story.create")}
        </Button>
      </Page>
    );
  }

  const dataFile = dataFiles.find((file) => file.path === dataPath);
  const dataValid = (() => {
    try {
      JSON.parse(dataText);
      return true;
    } catch {
      return false;
    }
  })();

  return (
    <LocaleScopeContext.Provider value={scope}>
      <div
        className={cn(
          !embedded && "mx-auto w-full px-4 py-6 lg:px-8",
          !embedded && (preview ? "max-w-[1800px]" : "max-w-6xl"),
        )}
      >
        {!embedded && (
          <PageHeader
            crumbs={crumbs}
            title={title}
            actions={
              <>
                <span
                  className={cn(
                    "mr-1 text-xs",
                    dirty ? "text-warning" : "text-muted-foreground",
                  )}
                  aria-live="polite"
                >
                  {dirty ? t("editor.unsaved") : t("editor.saved")}
                </span>
                <Button
                  variant="outline"
                  onClick={() => setPreview(!preview)}
                  aria-pressed={preview}
                >
                  {preview ? <EyeOff /> : <Eye />}
                  {t("story.preview")}
                </Button>
                <Button
                  onClick={save}
                  disabled={saving || !dirty || Boolean(validation)}
                >
                  <Send />
                  {saving ? t("editor.saving") : t("story.save")}
                </Button>
              </>
            }
          />
        )}

        <div
          role="status"
          className={cn(
            "mb-4 flex items-start gap-2 rounded-lg border px-4 py-3 text-sm",
            validation
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : warnings.length
                ? "border-warning/30 bg-warning/10"
                : "border-success/30 bg-success/10",
          )}
        >
          {validation ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
          ) : warnings.length > 0 ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          ) : (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
          )}
          <div className="min-w-0 flex-1">
            {validation ? (
              <>
                <p className="font-medium">{t("story.qaBlocked")}</p>
                <p className="mt-0.5 break-words text-xs">{validation}</p>
              </>
            ) : warnings.length > 0 ? (
              <details>
                <summary className="cursor-pointer font-medium">
                  {t("story.qaWarnings", { count: String(warnings.length) })}
                </summary>
                <ul className="mt-1.5 list-disc pl-5 text-xs text-muted-foreground">
                  {warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </details>
            ) : (
              <p className="font-medium">{t("story.qaOk")}</p>
            )}
          </div>
        </div>

        <div
          className={cn(
            "grid gap-6",
            preview && "2xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]",
          )}
        >
          <Tabs defaultValue="scenes">
            <TabsList>
              <TabsTrigger value="scenes">
                {t("story.scenes")} ({story.scenes.length})
              </TabsTrigger>
              <TabsTrigger value="views">
                {t("story.views")} ({views?.views?.length ?? "?"})
              </TabsTrigger>
              <TabsTrigger value="data">
                {t("story.data")} ({dataFiles.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="scenes" className="mt-4">
              <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
                <div>
                  <ol className="grid gap-1">
                    {story.scenes.map((item, index) => {
                      const n = numbers.get(item.id);
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setSelected(index)}
                            aria-current={index === selected}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent cursor-pointer",
                              index === selected && "bg-accent font-medium",
                            )}
                          >
                            <span className="w-7 shrink-0 text-xs text-muted-foreground">
                              {n === null || n === undefined
                                ? "◆"
                                : String(n).padStart(2, "0")}
                            </span>
                            <span className="truncate">
                              {item.name[scope.active ?? locale] ??
                                item.name[story.defaultLocale] ??
                                item.id}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-2"
                    onClick={addScene}
                  >
                    <Plus />
                    {t("story.addScene")}
                  </Button>
                </div>
                {scene && (
                  <div className="rounded-xl border bg-card p-4">
                    <div className="mb-4 flex items-center gap-2">
                      <code className="text-xs text-muted-foreground">
                        #{scene.id}
                      </code>
                      <div className="flex-1" />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={selected === 0}
                        onClick={() => moveScene(selected, -1)}
                        aria-label={t("story.moveUp")}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={selected >= story.scenes.length - 1}
                        onClick={() => moveScene(selected, 1)}
                        aria-label={t("story.moveDown")}
                      >
                        <ArrowDown />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={story.scenes.length <= 1}
                        onClick={() => removeScene(selected)}
                        aria-label={t("story.removeScene")}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    <SceneForm
                      key={scene.id}
                      scene={scene}
                      story={story}
                      views={views}
                      layouts={storyLayouts}
                      onChange={(next) => setScene(selected, next)}
                      capture={canCapture ? captureScene : undefined}
                    />
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="views" className="mt-4">
              <Textarea
                aria-label="views.json"
                rows={28}
                spellCheck={false}
                className="font-mono text-xs"
                value={viewsText}
                onChange={(event) => {
                  setViewsText(event.target.value);
                  markEdited();
                }}
              />
            </TabsContent>

            <TabsContent value="data" className="mt-4">
              <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
                <ul className="grid content-start gap-1">
                  {dataFiles.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        onClick={() => {
                          setDataPath(file.path);
                          setDataText(file.content);
                        }}
                        className={cn(
                          "w-full truncate rounded-md px-2 py-1.5 text-left font-mono text-xs hover:bg-accent cursor-pointer",
                          file.path === dataPath && "bg-accent",
                        )}
                      >
                        {file.path.slice(`${base}/data/`.length)}
                      </button>
                    </li>
                  ))}
                  <li>
                    <form
                      className="mt-2 flex gap-1"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (/^[a-z0-9][a-z0-9._-]*\.json$/.test(newFile)) {
                          setDataPath(`${base}/data/${newFile}`);
                          setDataText("{}\n");
                          setNewFile("");
                        }
                      }}
                    >
                      <Input
                        aria-label={t("story.fileName")}
                        placeholder={t("story.fileName")}
                        value={newFile}
                        onChange={(event) =>
                          setNewFile(event.target.value.toLowerCase())
                        }
                        className="h-8 font-mono text-xs"
                      />
                      <Button
                        type="submit"
                        variant="outline"
                        size="icon-sm"
                        aria-label={t("story.newFile")}
                      >
                        <Plus />
                      </Button>
                    </form>
                  </li>
                </ul>
                {dataPath && (
                  <div className="grid gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <code>{dataPath}</code>
                      <span
                        className={
                          dataValid ? "text-success" : "text-destructive"
                        }
                      >
                        {dataValid ? t("story.valid") : t("story.invalidJson")}
                      </span>
                      <div className="flex-1" />
                      <Button
                        size="sm"
                        disabled={
                          !dataValid || saving || dataText === dataFile?.content
                        }
                        onClick={() =>
                          void commit(
                            `story(${slug}): ${dataFile ? "update" : "add"} ${dataPath.split("/").pop()}`,
                            [
                              dataFile?.commit
                                ? {
                                    action: "update",
                                    path: dataPath,
                                    content: dataText,
                                    lastCommitId: dataFile.commit.id,
                                  }
                                : {
                                    action: "create",
                                    path: dataPath,
                                    content: dataText,
                                  },
                            ],
                            "data",
                          )
                        }
                      >
                        {t("common.save")}
                      </Button>
                    </div>
                    <Textarea
                      aria-label={dataPath}
                      rows={26}
                      spellCheck={false}
                      className="font-mono text-xs"
                      value={dataText}
                      onChange={(event) => setDataText(event.target.value)}
                    />
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>

          {preview && (
            <div className="min-w-0 2xl:sticky 2xl:top-20 2xl:h-[calc(100vh-6rem)]">
              <StoryPreview
                slug={slug}
                story={merged ?? story}
                views={views}
                scene={scene?.id}
                locale={scope.active}
                onVerdict={setRenderer}
                onCapture={setCanCapture}
                handle={previewHandle}
              />
            </div>
          )}
        </div>
      </div>
    </LocaleScopeContext.Provider>
  );
}
