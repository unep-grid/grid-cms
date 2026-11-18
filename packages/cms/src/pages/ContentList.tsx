import {
  AppWindow,
  FileText,
  Globe,
  LayoutGrid,
  List,
  Plus,
  Search,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { LocaleChip, Page, PageHeader, StatusBadge } from "@/components/common";
import { NewEntryDialog } from "@/components/NewEntryDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { ApiError, api, type RepoFile } from "@/lib/api";
import { docTitle, site, type Doc } from "@/lib/content";
import { formatDate, useI18n, type MessageKey } from "@/lib/i18n";
import { fieldsOf } from "@/lib/schema";
import { Link, navigate } from "@/lib/router";
import { useRepo } from "@/lib/store";
import { cn } from "@/lib/utils";

function imageOf(doc: Doc): string | undefined {
  for (const file of Object.values(doc.files)) {
    const image = file.data.image;
    if (typeof image === "string" && image.startsWith("/media/")) {
      return image;
    }
  }
  return undefined;
}

function Thumb({ doc, className }: { doc: Doc; className?: string }) {
  const image = imageOf(doc);
  return image ? (
    <img
      src={image.replace(/\.webp$/, "-480.webp")}
      onError={(event) => {
        const img = event.currentTarget;
        if (!img.src.endsWith(image)) {
          img.src = image;
        }
      }}
      alt=""
      loading="lazy"
      className={cn("rounded-md object-cover", className)}
    />
  ) : (
    <span
      className={cn(
        "grid place-items-center rounded-md bg-muted text-muted-foreground",
        className,
      )}
    >
      <FileText className="size-4" />
    </span>
  );
}

const TYPE_ICONS: Record<string, typeof FileText> = {
  page: FileText,
  story: Globe,
  embed: AppWindow,
};

function TypeBadge({ type }: { type: string }) {
  const { t } = useI18n();
  const Icon = TYPE_ICONS[type] ?? FileText;
  const known = ["page", "story", "embed"].includes(type);
  return (
    <Badge variant={type === "page" ? "muted" : "outline"}>
      <Icon className="size-3" />
      {known ? t(`type.${type}` as MessageKey) : type}
    </Badge>
  );
}

/**
 * The home page, from the site settings file: one key, so two pages can
 * never both be home. Changing it is a one-line commit.
 */
function useHomePage(enabled: boolean) {
  const { t, locale } = useI18n();
  const { watchBuild } = useRepo();
  const path = site.homePage?.settings ?? "content/site.json";
  const field = site.homePage?.field ?? "home";
  const [file, setFile] = useState<RepoFile>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (enabled) {
      api.file(path).then(setFile, () => setFile(undefined));
    }
  }, [enabled, path]);

  const settings = (() => {
    try {
      return file ? (JSON.parse(file.content) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  })();

  const setHome = async (doc: Doc) => {
    const content = `${JSON.stringify({ ...settings, [field]: doc.key }, null, 2)}\n`;
    setSaving(true);
    try {
      const commit = await api.commit(`site: home page is ${doc.key}`, [
        file?.commit
          ? { action: "update", path, content, lastCommitId: file.commit.id }
          : { action: "create", path, content },
      ]);
      toast.success(t("list.homeSet", { title: docTitle(doc, locale) }));
      setFile(await api.file(path));
      watchBuild(commit.id);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return { home: { key: settings[field] }, setHome, saving };
}

function localeState(doc: Doc, locale: string) {
  const file = doc.files[locale];
  if (!file) {
    return "missing" as const;
  }
  return file.data.status === "published"
    ? ("published" as const)
    : ("draft" as const);
}

export function ContentList({ collection }: { collection: string }) {
  const { t, locale } = useI18n();
  const { docs, loading } = useRepo();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [view, setView] = useState<"list" | "grid">("list");
  const [creating, setCreating] = useState(false);
  const config = site.collections[collection];
  const label = config?.label[locale] ?? collection;
  const hasType = config
    ? fieldsOf(config.schema).some((f) => f.name === "type")
    : false;
  const homeEnabled = site.homePage?.collection === collection;
  const { home, setHome, saving: savingHome } = useHomePage(homeEnabled);

  const items = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return docs
      .filter((doc) => doc.collection === collection)
      .filter(
        (doc) =>
          !needle ||
          site.locales.some((code) =>
            String(doc.files[code]?.data.title ?? "")
              .toLowerCase()
              .includes(needle),
          ),
      )
      .filter((doc) =>
        status === "all"
          ? true
          : Object.values(doc.files).some(
              (file) => (file.data.status ?? "draft") === status,
            ),
      );
  }, [docs, collection, query, status]);

  if (!config) {
    return (
      <Page>
        <PageHeader title={collection} subtitle="Unknown collection" />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: t("nav.content") }, { label }]}
        title={label}
        subtitle={t("list.subtitle", { name: label.toLowerCase() })}
        actions={
          <>
            <div className="hidden rounded-md border p-0.5 sm:flex">
              <Button
                variant={view === "list" ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={() => setView("list")}
                aria-label="List"
              >
                <List />
              </Button>
              <Button
                variant={view === "grid" ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={() => setView("grid")}
                aria-label="Grid"
              >
                <LayoutGrid />
              </Button>
            </div>
            <Button onClick={() => setCreating(true)}>
              <Plus />
              {t("list.new")}
            </Button>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("common.search")}
            className="pl-8"
            aria-label={t("common.search")}
          />
        </div>
        <NativeSelect
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="w-40"
          aria-label={t("list.status")}
        >
          <option value="all">
            {t("list.status")}: {t("common.all")}
          </option>
          <option value="published">{t("status.published")}</option>
          <option value="draft">{t("status.draft")}</option>
        </NativeSelect>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("common.loading")}
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed py-14 text-center text-sm text-muted-foreground">
          {t("list.empty")}
        </p>
      ) : view === "grid" ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((doc) => (
            <li key={doc.key}>
              <Link
                href={`/content/${collection}/${doc.key}`}
                className="block overflow-hidden rounded-xl border bg-card hover:border-foreground/30"
              >
                <Thumb
                  doc={doc}
                  className="aspect-[16/9] w-full rounded-none"
                />
                <div className="space-y-2 p-3">
                  <p className="line-clamp-2 text-sm font-medium">
                    {docTitle(doc, locale)}
                  </p>
                  <div className="flex items-center gap-1">
                    {site.locales.map((code) => (
                      <LocaleChip
                        key={code}
                        locale={code}
                        state={localeState(doc, code)}
                      />
                    ))}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {formatDate(doc.updated?.date, locale)}
                    </span>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                {homeEnabled && (
                  <th className="w-16 px-4 py-2.5 text-center font-medium">
                    {t("list.home")}
                  </th>
                )}
                <th className="px-4 py-2.5 font-medium">{t("list.title")}</th>
                {hasType && (
                  <th className="px-4 py-2.5 font-medium">{t("list.type")}</th>
                )}
                <th className="px-4 py-2.5 font-medium">
                  {t("list.languages")}
                </th>
                <th className="px-4 py-2.5 font-medium">{t("list.status")}</th>
                <th className="px-4 py-2.5 font-medium">{t("list.updated")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((doc) => {
                const main =
                  doc.files[locale] ??
                  doc.files[site.defaultLocale] ??
                  Object.values(doc.files)[0];
                return (
                  <tr
                    key={doc.key}
                    className="cursor-pointer hover:bg-accent/50"
                    onClick={() =>
                      navigate(`/content/${collection}/${doc.key}`)
                    }
                  >
                    {homeEnabled && (
                      <td
                        className="px-4 py-2.5 text-center"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          type="radio"
                          name="home-page"
                          className="size-4 cursor-pointer accent-[var(--highlight)]"
                          checked={home.key === doc.key}
                          disabled={
                            savingHome || main?.data.status !== "published"
                          }
                          onChange={() => void setHome(doc)}
                          aria-label={`${t("list.homeLabel")}: ${docTitle(doc, locale)}`}
                          title={t("list.homeLabel")}
                        />
                      </td>
                    )}
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/content/${collection}/${doc.key}`}
                        className="flex items-center gap-3 font-medium"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Thumb doc={doc} className="h-9 w-14 shrink-0" />
                        <span className="line-clamp-2">
                          {docTitle(doc, locale)}
                        </span>
                      </Link>
                    </td>
                    {hasType && (
                      <td className="px-4 py-2.5">
                        <TypeBadge type={String(main?.data.type ?? "page")} />
                      </td>
                    )}
                    <td className="px-4 py-2.5">
                      <span className="flex gap-1">
                        {site.locales.map((code) => (
                          <LocaleChip
                            key={code}
                            locale={code}
                            state={localeState(doc, code)}
                          />
                        ))}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={main?.data.status} />
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      <span className="block">
                        {formatDate(doc.updated?.date, locale)}
                      </span>
                      <span className="block text-xs">
                        {doc.updated?.author}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <NewEntryDialog
        collection={collection}
        open={creating}
        onOpenChange={setCreating}
      />
    </Page>
  );
}
