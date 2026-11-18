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
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { LocaleChip, PageHeader, StatusBadge } from "@/components/common";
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
import { StoryEditor } from "@/pages/StoryEditor";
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

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [active, setActive] = useState<string>("");
  const [preview, setPreview] = useState(() => window.innerWidth >= 1280);
  const [saving, setSaving] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [conflict, setConflict] = useState<string[]>();
  const [deleting, setDeleting] = useState(false);
  const [history, setHistory] = useState<CommitInfo[]>([]);
  const [editorVersion, setEditorVersion] = useState(0);
  const [pageTab, setPageTab] = useState<"page" | "story">("page");
  const [intent, setIntent] = useState<{ publish?: boolean }>({});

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
        next[fresh] = {
          locale: fresh,
          slug: docKey,
          path: filePath(collection, fresh, docKey),
          data: {
            title: params.get("title") ?? docKey,
            status: "draft",
            date: new Date().toISOString().slice(0, 10),
            translationKey: docKey,
          },
          body: "",
          dirty: true,
          rev: 1,
        };
      }
      return next;
    });
  }, [doc, loading, collection, docKey, search]);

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

  const dirty = Object.values(drafts).some((draft) => draft.dirty);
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
    const data = { ...current.data, [name]: value };
    // A page turning into a story gets its own story folder by default.
    if (name === "type" && value === "story" && !data.story) {
      data.story = docKey;
    }
    update({ data });
  };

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
    setIssues(problems);
    if (problems.length > 0 || prepared.length === 0) {
      return;
    }
    const latest = (path: string, fallback?: string) =>
      options.force?.find((file) => file.path === path)?.commit?.id ?? fallback;
    const actions: CommitAction[] = prepared.map((draft) => {
      const content = fileContent(draft);
      const lastCommitId = latest(draft.path, draft.base?.commit?.id);
      return lastCommitId
        ? { action: "update", path: draft.path, content, lastCommitId }
        : { action: "create", path: draft.path, content };
    });
    const verb = prepared.every((draft) => !draft.base)
      ? "add"
      : options.publish
        ? "publish"
        : "update";
    const message = `content(${collection}): ${verb} ${docKey} (${prepared.map((draft) => draft.locale).join(", ")})`;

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
    const latest = await api.files("content");
    await save({ ...intent, force: latest.files });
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
  // A story page edits its story in a second tab.
  const storySlug =
    current.data.type === "story" && typeof current.data.story === "string"
      ? current.data.story
      : undefined;

  return (
    <div
      className={cn(
        "mx-auto w-full px-4 py-6 lg:px-8",
        preview ? "max-w-[1700px]" : "max-w-6xl",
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
            <Button
              variant="outline"
              onClick={() => setPreview(!preview)}
              aria-pressed={preview}
            >
              {preview ? <EyeOff /> : <Eye />}
              {preview ? t("editor.hidePreview") : t("editor.preview")}
            </Button>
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

      {storySlug && (
        <div className="mb-4 flex gap-1 rounded-lg bg-muted p-1" role="tablist">
          {(["page", "story"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={pageTab === tab}
              onClick={() => setPageTab(tab)}
              className={cn(
                "flex-1 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground cursor-pointer sm:flex-none",
                pageTab === tab && "bg-card text-foreground shadow-sm",
              )}
            >
              {t(tab === "page" ? "editor.tabPage" : "editor.tabStory")}
            </button>
          ))}
        </div>
      )}
      {storySlug && pageTab === "story" && (
        <StoryEditor key={storySlug} slug={storySlug} embedded />
      )}

      <div
        className={cn(
          "grid gap-6",
          preview
            ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
            : "lg:grid-cols-[minmax(0,1fr)_300px]",
          // Kept mounted under the Story tab: the page draft stays as is.
          storySlug && pageTab === "story" && "hidden",
        )}
      >
        <div className="min-w-0 space-y-4">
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
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium">{t("editor.body")}</span>
            <MarkdownEditor
              key={`${activeLocale}:${editorVersion}`}
              value={current.body}
              locale={activeLocale}
              onChange={(body) => update({ body })}
            />
          </div>
          {preview && (
            <div className="grid gap-4 sm:grid-cols-2">{sidebar()}</div>
          )}
        </div>
        {preview ? (
          <div className="min-w-0 xl:sticky xl:top-20 xl:h-[calc(100vh-6rem)]">
            <PreviewPane
              files={files}
              drafts={previewDrafts}
              page={{ collection, locale: activeLocale, slug: current.slug }}
            />
          </div>
        ) : (
          <aside className="space-y-4">{sidebar()}</aside>
        )}
      </div>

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
        {fields.length > 0 && (
          <Section title={t("editor.details")}>
            <FieldsForm
              fields={fields}
              data={current?.data ?? {}}
              locale={activeLocale}
              onChange={setField}
            />
          </Section>
        )}
        <Section title={t("editor.translations")}>
          <ul className="grid gap-2">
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
            <ol className="grid gap-2.5">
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
