import {
  ExternalLink,
  Eye,
  EyeOff,
  History,
  MoreHorizontal,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { LocaleChip, PageHeader, StatusBadge } from "@/components/common";
import {
  TypeBadge,
  pageTypeField,
  pageTypeOf,
  type PageType,
} from "@/components/PageType";
import { Button } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/overlays";
import { FieldsForm } from "@/editor/FieldsForm";
import { MarkdownEditor } from "@/editor/MarkdownEditor";
import { PreviewPane } from "@/editor/PreviewPane";
import {
  StoryEditor,
  type StoryHandle,
  type StoryState,
} from "@/pages/StoryEditor";
import {
  ApiError,
  api,
  type CommitAction,
  type CommitInfo,
  type RepoFile,
} from "@/lib/api";
import {
  LOCALE_NAMES,
  filePath,
  parseFile,
  serialize,
  site,
  type Doc,
  type LocaleFile,
} from "@/lib/content";
import { fillRoute } from "@fxi/gridstatic";
import { formatDate, useI18n } from "@/lib/i18n";
import { frontmatterBlock } from "@/lib/markdown";
import { navigate, setNavigationGuard, useLocation } from "@/lib/router";
import { fieldsOf, validate } from "@/lib/schema";
import { useRepo } from "@/lib/store";
import { cn } from "@/lib/utils";

interface Draft {
  locale: string;
  slug: string;
  path: string;
  data: Record<string, unknown>;
  body: string;
  /**
   * The version this draft was started from; undefined for a new file. A
   * dirty draft keeps it until saved, so a newer commit by someone else
   * shows up as a conflict instead of being overwritten.
   */
  base?: LocaleFile;
  dirty: boolean;
  /** Bumped on every edit: tells a save which edits it actually contained. */
  rev: number;
  /** Saved while still being edited: adopt our own commit as the new base. */
  rebase?: boolean;
}

function fromFile(file: LocaleFile): Draft {
  return {
    locale: file.locale,
    slug: file.slug,
    path: file.path,
    data: { ...file.data },
    body: file.body,
    base: file,
    dirty: false,
    rev: 0,
  };
}

/** Keeps the original frontmatter text when no field changed: minimal diffs. */
function fileContent(draft: Draft): string {
  const unchanged =
    draft.base &&
    JSON.stringify(draft.data) === JSON.stringify(draft.base.data);
  const original =
    unchanged && draft.base ? frontmatterBlock(draft.base.raw) : undefined;
  return original
    ? `${original}\n${draft.body.trim()}\n`
    : serialize(draft.data, draft.body);
}

function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card">
      <h2 className="flex items-center justify-between border-b px-4 py-2.5 text-sm font-semibold">
        {title}
        {aside}
      </h2>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Editor({
  collection,
  docKey,
}: {
  collection: string;
  docKey: string;
}) {
  const { t, locale: uiLocale } = useI18n();
  const { docs, files, loading, refresh, watchBuild, status } = useRepo();
  const location = useLocation();
  const search = location.search;
  const config = site.collections[collection];
  const doc: Doc | undefined = docs.find(
    (candidate) =>
      candidate.collection === collection && candidate.key === docKey,
  );
  const fields = useMemo(
    () => (config ? fieldsOf(config.schema) : []),
    [config],
  );
  const typeField = useMemo(() => pageTypeField(collection), [collection]);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [active, setActive] = useState<string>("");
  const [preview, setPreview] = useState(() => window.innerWidth >= 1280);
  const [saving, setSaving] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [conflict, setConflict] = useState<string[]>();
  const [deleting, setDeleting] = useState(false);
  const [history, setHistory] = useState<CommitInfo[]>([]);
  const [editorVersion, setEditorVersion] = useState(0);
  const [intent, setIntent] = useState<{ publish?: boolean }>({});
  // A story page: the story editor's state, and how to save its files.
  const [storyState, setStoryState] = useState<StoryState>({ dirty: false });
  const [storyReload, setStoryReload] = useState(0);
  // Bumped to drop the story's unsaved edits (a conflict reloaded theirs).
  const [storyReset, setStoryReset] = useState(0);
  const storyHandle = useRef<StoryHandle>(null);

  // Sync drafts with the repo, keeping unsaved work.
  useEffect(() => {
    if (loading) {
      return;
    }
    setDrafts((current) => {
      const next: Record<string, Draft> = {};
      for (const [code, file] of Object.entries(doc?.files ?? {})) {
        const existing = current[code];
        if (!existing?.dirty) {
          next[code] = fromFile(file);
        } else if (existing.rebase) {
          next[code] = { ...existing, base: file, rebase: false };
        } else {
          next[code] = existing;
        }
      }
      // Unsaved work survives even if the file vanished from the repo.
      for (const [code, draft] of Object.entries(current)) {
        if (!next[code] && draft.dirty) {
          next[code] = draft;
        }
      }
      const params = new URLSearchParams(search);
      const fresh = params.get("new");
      if (fresh && !next[fresh] && site.locales.includes(fresh)) {
        const type = params.get("type");
        next[fresh] = {
          locale: fresh,
          slug: docKey,
          path: filePath(collection, fresh, docKey),
          data: {
            title: params.get("title") ?? docKey,
            status: "draft",
            date: new Date().toISOString().slice(0, 10),
            translationKey: docKey,
            // Picked in New entry, fixed after.
            ...(typeField && type && typeField.options?.includes(type)
              ? { [typeField.name]: type }
              : {}),
          },
          body: "",
          dirty: true,
          rev: 1,
        };
      }
      return next;
    });
  }, [doc, loading, collection, docKey, search, typeField]);

  const locales = site.locales.filter((code) => drafts[code]);
  const current = drafts[active] ?? drafts[locales[0] ?? ""];
  const activeLocale = current?.locale ?? "";

  useEffect(() => {
    if (!drafts[active] && locales[0]) {
      setActive(locales.includes(uiLocale) ? uiLocale : locales[0]);
    }
  }, [active, drafts, locales, uiLocale]);

  useEffect(() => {
    if (current?.base) {
      api.history(current.path).then(setHistory, () => setHistory([]));
    } else {
      setHistory([]);
    }
  }, [current?.path, current?.base?.commit?.id]);

  const pageType: PageType = pageTypeOf(typeField, current?.data ?? {});
  const isStory = pageType === "story";
  // The story lives with the page, under its key (`storyFolder` of the site).
  const storyDir = `stories/${docKey}`;
  // A redirect renders nothing worth previewing.
  const hasPreview = pageType !== "redirect";
  const showPreview = preview && hasPreview;
  const dirty =
    Object.values(drafts).some((draft) => draft.dirty) ||
    (isStory && storyState.dirty);
  useEffect(() => {
    if (!dirty) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    // In-app links and back/forward do not fire beforeunload.
    setNavigationGuard(() => window.confirm(t("editor.leave")));
    return () => {
      window.removeEventListener("beforeunload", warn);
      setNavigationGuard(undefined);
    };
  }, [dirty, t]);

  const update = useCallback(
    (change: Partial<Pick<Draft, "data" | "body">>) => {
      setDrafts((all) => {
        const draft = all[activeLocale];
        return draft
          ? {
              ...all,
              [activeLocale]: {
                ...draft,
                ...change,
                dirty: true,
                rev: draft.rev + 1,
              },
            }
          : all;
      });
    },
    [activeLocale],
  );
  const setField = (name: string, value: unknown) => {
    if (!current) {
      return;
    }
    update({ data: { ...current.data, [name]: value } });
  };

  // The page titles by locale: a story page's story takes them on save.
  const pageTitles = useMemo(
    () =>
      Object.fromEntries(
        Object.values(drafts).map((draft) => [
          draft.locale,
          String(draft.data.title ?? ""),
        ]),
      ),
    [drafts],
  );

  const previewDrafts = useMemo(
    () =>
      Object.fromEntries(
        Object.values(drafts)
          .filter((draft) => draft.dirty)
          .map((draft) => [draft.path, fileContent(draft)]),
      ),
    [drafts],
  );

  if (!config) {
    return <div className="p-8">Unknown collection</div>;
  }
  if (loading) {
    return (
      <p className="p-8 text-sm text-muted-foreground">{t("common.loading")}</p>
    );
  }
  if (!current) {
    return (
      <div className="p-8 text-sm">
        Not found.{" "}
        <button
          className="underline"
          onClick={() => navigate(`/content/${collection}`)}
        >
          Back
        </button>
      </div>
    );
  }

  const save = async (
    options: { publish?: boolean; force?: RepoFile[] } = {},
  ) => {
    const targets = Object.values(drafts).filter(
      (draft) =>
        draft.dirty || (options.publish && draft.locale === activeLocale),
    );
    const prepared = targets.map((draft) => ({
      ...draft,
      data:
        options.publish && draft.locale === activeLocale
          ? { ...draft.data, status: "published" }
          : draft.data,
    }));
    const problems = prepared.flatMap((draft) =>
      validate(config.schema, draft.data).map(
        (issue) => `${draft.locale.toUpperCase()} · ${issue}`,
      ),
    );
    if (isStory && storyState.error) {
      problems.push(`${t("story.title")} · ${storyState.error}`);
    } else if (isStory && !storyState.ready) {
      // The story is still loading: saving now would commit the page alone.
      problems.push(`${t("story.title")} · ${t("common.loading")}`);
    }
    setIssues(problems);
    // The story's files go in the same commit, its title following the
    // page's: one save, one build.
    const storyActions =
      isStory && problems.length === 0
        ? (storyHandle.current?.actions(pageTitles) ?? [])
        : [];
    if (
      problems.length > 0 ||
      (prepared.length === 0 && storyActions.length === 0)
    ) {
      return;
    }
    const latest = (path: string, fallback?: string) =>
      options.force?.find((file) => file.path === path)?.commit?.id ?? fallback;
    const actions: CommitAction[] = [
      ...prepared.map((draft) => ({
        path: draft.path,
        content: fileContent(draft),
        lastCommitId: draft.base?.commit?.id,
      })),
      ...storyActions.map((action) => ({
        path: action.path,
        content: action.content ?? "",
        lastCommitId:
          action.action === "update" ? action.lastCommitId : undefined,
      })),
    ].map(({ path, content, lastCommitId }) => {
      const base = latest(path, lastCommitId);
      return base
        ? { action: "update", path, content, lastCommitId: base }
        : { action: "create", path, content };
    });
    const verb =
      prepared.length > 0 && prepared.every((draft) => !draft.base)
        ? "add"
        : options.publish
          ? "publish"
          : "update";
    const scope = [
      ...prepared.map((draft) => draft.locale),
      ...(storyActions.length > 0 ? ["story"] : []),
    ];
    const message = `content(${collection}): ${verb} ${docKey} (${scope.join(", ")})`;

    setSaving(true);
    try {
      const commit = await api.commit(message, actions);
      setDrafts((all) => {
        const next = { ...all };
        for (const draft of prepared) {
          const now = all[draft.locale];
          next[draft.locale] =
            now && now.rev !== draft.rev
              ? // Typed during the save: keep the newer text, rebased on our commit.
                { ...now, rebase: true }
              : { ...draft, dirty: false };
        }
        return next;
      });
      if (storyActions.length > 0) {
        setStoryReload((n) => n + 1);
      }
      setConflict(undefined);
      setIntent({});
      toast.success(options.publish ? t("build.building") : t("editor.saved"), {
        description: commit.message,
      });
      if (location.searchParams.has("new")) {
        navigate(`/content/${collection}/${docKey}`, { replace: true });
      }
      await refresh();
      watchBuild(commit.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setIntent({ publish: options.publish });
        setConflict(error.body.paths ?? []);
      } else {
        toast.error(error instanceof Error ? error.message : String(error));
      }
    } finally {
      setSaving(false);
    }
  };

  /** Drop our version of the conflicting files and load the current ones. */
  const reloadTheirs = async () => {
    if ((conflict ?? []).some((path) => path.startsWith(`${storyDir}/`))) {
      setStoryReset((n) => n + 1);
    }
    const latest = await api.files("content");
    setDrafts((all) => {
      const next = { ...all };
      for (const path of conflict ?? []) {
        const draft = Object.values(next).find(
          (candidate) => candidate.path === path,
        );
        if (!draft) {
          continue;
        }
        const theirs = latest.files.find((file) => file.path === path);
        const parsed = theirs ? parseFile(theirs) : undefined;
        if (parsed) {
          next[draft.locale] = fromFile(parsed);
        } else {
          delete next[draft.locale];
        }
      }
      return next;
    });
    setConflict(undefined);
    setIntent({});
    setEditorVersion((version) => version + 1);
    await refresh();
  };

  /** Save ours on top of theirs, with the same intent (save or publish). */
  const overwrite = async () => {
    const [latest, story] = await Promise.all([
      api.files("content"),
      isStory
        ? api.files(storyDir).catch(() => ({ files: [] as RepoFile[] }))
        : { files: [] as RepoFile[] },
    ]);
    // Only the files reported in conflict take the newer base: any other
    // file changed since still conflicts.
    const paths = new Set(conflict ?? []);
    await save({
      ...intent,
      force: [...latest.files, ...story.files].filter((file) =>
        paths.has(file.path),
      ),
    });
  };

  const addTranslation = (code: string) => {
    const source = current;
    setDrafts((all) => ({
      ...all,
      [code]: {
        locale: code,
        slug: source.slug,
        path: filePath(collection, code, source.slug),
        data: { ...source.data, status: "draft", translationKey: docKey },
        body: source.body,
        dirty: true,
        rev: 1,
      },
    }));
    setActive(code);
  };

  const removeTranslation = async () => {
    setDeleting(false);
    if (!current.base?.commit) {
      setDrafts(({ [activeLocale]: _removed, ...rest }) => rest);
      return;
    }
    try {
      const commit = await api.commit(
        `content(${collection}): delete ${docKey} (${activeLocale})`,
        [
          {
            action: "delete",
            path: current.path,
            lastCommitId: current.base.commit.id,
          },
        ],
      );
      await refresh();
      watchBuild(commit.id);
      if (locales.length <= 1) {
        navigate(`/content/${collection}`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const liveUrl =
    status?.siteUrl && current.base && current.data.status === "published"
      ? `${status.siteUrl}${fillRoute(config.route, { locale: activeLocale, slug: current.slug })}`
      : undefined;
  const missing = site.locales.filter((code) => !drafts[code]);
  const title = String(current.data.title ?? "");
  // Fields of this type only (embed address, redirect target): the body of
  // an embed or redirect page. The others go to Details.
  const typeFields = fields.filter(
    (field) => typeField && field.when?.[typeField.name] !== undefined,
  );
  const detailFields = fields.filter(
    (field) => !typeFields.includes(field) && field.kind !== "page-type",
  );
  const titleInput = (
    <div className="grid gap-1.5">
      <Label htmlFor="title">
        {t("new.field.title")} ({activeLocale.toUpperCase()})
      </Label>
      <Input
        id="title"
        lang={activeLocale}
        value={title}
        onChange={(event) => setField("title", event.target.value)}
        className="h-11 text-base font-medium"
      />
    </div>
  );

  return (
    <div
      className={cn(
        "mx-auto w-full px-4 py-6 lg:px-8",
        showPreview
          ? isStory
            ? "max-w-[1800px]"
            : "max-w-[1700px]"
          : "max-w-6xl",
      )}
    >
      <PageHeader
        crumbs={[
          { label: t("nav.content") },
          {
            label: config.label[uiLocale] ?? collection,
            href: `/content/${collection}`,
          },
          { label: t("editor.title") },
        ]}
        title={title || docKey}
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
            {hasPreview && (
              <Button
                variant="outline"
                onClick={() => setPreview(!preview)}
                aria-pressed={preview}
              >
                {preview ? <EyeOff /> : <Eye />}
                {preview ? t("editor.hidePreview") : t("editor.preview")}
              </Button>
            )}
            {current.data.status === "published" ? (
              <Button onClick={() => void save()} disabled={saving || !dirty}>
                <Send />
                {saving ? t("editor.saving") : t("editor.publish")}
              </Button>
            ) : (
              <>
                <Button
                  variant="outline"
                  onClick={() => void save()}
                  disabled={saving || !dirty}
                >
                  {saving ? t("editor.saving") : t("editor.saveDraft")}
                </Button>
                <Button
                  onClick={() => void save({ publish: true })}
                  disabled={saving}
                >
                  <Send />
                  {t("editor.publish")}
                </Button>
              </>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="More">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {liveUrl && (
                  <DropdownMenuItem
                    onSelect={() => window.open(liveUrl, "_blank", "noopener")}
                  >
                    <ExternalLink />
                    {t("build.view")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  destructive
                  onSelect={() => setDeleting(true)}
                >
                  <Trash2 />
                  {t("editor.removeTranslation")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-1 border-b">
        {locales.map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setActive(code)}
            aria-current={code === activeLocale}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground cursor-pointer hover:text-foreground",
              code === activeLocale &&
                "border-foreground font-medium text-foreground",
            )}
          >
            <LocaleChip
              locale={code}
              state={
                drafts[code]?.data.status === "published"
                  ? "published"
                  : "draft"
              }
            />
            {LOCALE_NAMES[code] ?? code}
            {code === site.defaultLocale && (
              <span className="text-xs text-muted-foreground">(default)</span>
            )}
            {drafts[code]?.dirty && (
              <span
                className="size-1.5 rounded-full bg-warning"
                aria-label={t("editor.unsaved")}
              />
            )}
          </button>
        ))}
        {missing.map((code) => (
          <Button
            key={code}
            variant="ghost"
            size="sm"
            onClick={() => addTranslation(code)}
            className="text-muted-foreground"
          >
            <Plus />
            {t("editor.addTranslation", { lang: code.toUpperCase() })}
          </Button>
        ))}
      </div>

      {issues.length > 0 && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <p className="font-medium">{t("editor.issues")}</p>
          <ul className="mt-1 list-disc pl-5">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      )}

      {isStory ? (
        // A story page: the story is the page. Its live preview sits next
        // to the scenes; the page's fields come after.
        <div className="space-y-6">
          {titleInput}
          <StoryEditor
            key={`${storyDir}:${storyReset}`}
            slug={docKey}
            embedded
            preview={showPreview}
            reload={storyReload}
            onState={setStoryState}
            handle={storyHandle}
            title={title}
            locale={activeLocale}
            locales={locales}
            titles={pageTitles}
          />
          <div className="grid gap-4 md:grid-cols-2">{sidebar()}</div>
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-1 gap-6",
            showPreview
              ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
              : "lg:grid-cols-[minmax(0,1fr)_300px]",
          )}
        >
          <div className="min-w-0 space-y-4">
            {titleInput}
            {pageType === "page" ? (
              <div className="grid gap-1.5">
                <span className="text-[13px] font-medium">
                  {t("editor.body")}
                </span>
                <MarkdownEditor
                  key={`${activeLocale}:${editorVersion}`}
                  value={current.body}
                  locale={activeLocale}
                  onChange={(body) => update({ body })}
                />
              </div>
            ) : (
              // Embed and redirect: an address, no body.
              <div className="rounded-xl border bg-card p-4">
                <FieldsForm
                  fields={typeFields}
                  data={current.data}
                  locale={activeLocale}
                  onChange={setField}
                />
              </div>
            )}
            {showPreview && (
              <div className="grid gap-4 sm:grid-cols-2">{sidebar()}</div>
            )}
          </div>
          {showPreview ? (
            <div className="min-w-0 xl:sticky xl:top-20 xl:h-[calc(100vh-6rem)]">
              <PreviewPane
                files={files}
                drafts={previewDrafts}
                page={{ collection, locale: activeLocale, slug: current.slug }}
              />
            </div>
          ) : (
            <aside className="min-w-0 space-y-4">{sidebar()}</aside>
          )}
        </div>
      )}

      <Dialog
        open={!!conflict}
        onOpenChange={(open) => !open && setConflict(undefined)}
      >
        <DialogContent
          title={t("editor.conflict.title")}
          description={t("editor.conflict.body", {
            paths: (conflict ?? []).join(", "),
          })}
        >
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => void reloadTheirs()}>
              {t("editor.conflict.reload")}
            </Button>
            <Button onClick={() => void overwrite()}>
              {t("editor.conflict.overwrite")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent
          title={t("editor.removeTranslation")}
          description={t("editor.deleteConfirm", {
            lang: activeLocale.toUpperCase(),
          })}
        >
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleting(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void removeTranslation()}
            >
              <Trash2 />
              {t("common.delete")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );

  function sidebar() {
    return (
      <>
        <Section
          title={t("list.status")}
          aside={<StatusBadge status={current?.data.status} />}
        >
          <div className="grid gap-3">
            <NativeSelect
              aria-label={t("list.status")}
              value={String(current?.data.status ?? "draft")}
              onChange={(event) => setField("status", event.target.value)}
            >
              <option value="draft">{t("status.draft")}</option>
              <option value="published">{t("status.published")}</option>
            </NativeSelect>
            <p className="break-all font-mono text-[11px] text-muted-foreground">
              {current?.path}
            </p>
          </div>
        </Section>
        {(detailFields.length > 0 || typeField) && (
          <Section
            title={t("editor.details")}
            // Fixed at creation: shown, never edited.
            aside={
              typeField && (
                <span title={t("new.typeFixed")}>
                  <TypeBadge type={pageType} />
                </span>
              )
            }
          >
            <FieldsForm
              fields={detailFields}
              data={current?.data ?? {}}
              locale={activeLocale}
              onChange={setField}
            />
          </Section>
        )}
        <Section title={t("editor.translations")}>
          <ul className="grid grid-cols-1 gap-2">
            {site.locales.map((code) => {
              const draft = drafts[code];
              return (
                <li key={code} className="flex items-center gap-2 text-sm">
                  <LocaleChip
                    locale={code}
                    state={
                      draft
                        ? draft.data.status === "published"
                          ? "published"
                          : "draft"
                        : "missing"
                    }
                  />
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left hover:underline disabled:no-underline cursor-pointer disabled:cursor-default"
                    disabled={!draft}
                    onClick={() => setActive(code)}
                  >
                    {draft ? (
                      String(draft.data.title ?? "")
                    ) : (
                      <span className="text-muted-foreground">
                        {t("editor.notTranslated")}
                      </span>
                    )}
                  </button>
                  {!draft && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => addTranslation(code)}
                      aria-label={t("editor.addTranslation", {
                        lang: code.toUpperCase(),
                      })}
                    >
                      <Plus />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>
        {history.length > 0 && (
          <Section
            title={t("editor.history")}
            aside={<History className="size-4 text-muted-foreground" />}
          >
            <ol className="grid grid-cols-1 gap-2.5">
              {history.slice(0, 6).map((commit) => (
                <li key={commit.id} className="text-xs">
                  <p className="truncate font-medium">{commit.message}</p>
                  <p className="text-muted-foreground">
                    {commit.author} · {formatDate(commit.date, uiLocale)} ·{" "}
                    <span className="font-mono">{commit.id.slice(0, 7)}</span>
                  </p>
                </li>
              ))}
            </ol>
          </Section>
        )}
      </>
    );
  }
}
