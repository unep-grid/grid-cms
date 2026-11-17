import { FilePen, GitCommitHorizontal, Languages } from "lucide-react";
import type { ReactNode } from "react";
import { Card, LocaleChip, Page, PageHeader } from "@/components/common";
import { docTitle, site, type Doc } from "@/lib/content";
import { formatDate, useI18n } from "@/lib/i18n";
import { Link } from "@/lib/router";
import { useRepo } from "@/lib/store";

function DocRow({ doc, aside }: { doc: Doc; aside?: ReactNode }) {
  const { locale } = useI18n();
  return (
    <li>
      <Link
        href={`/content/${doc.collection}/${doc.key}`}
        className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-accent/60"
      >
        <span className="min-w-0 flex-1 truncate font-medium">
          {docTitle(doc, locale)}
        </span>
        {aside}
      </Link>
    </li>
  );
}

function Panel({
  icon: Icon,
  title,
  count,
  children,
}: {
  icon: typeof FilePen;
  title: string;
  count: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Card>
      <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
        <Icon className="size-4 text-muted-foreground" />
        {title}
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          {count}
        </span>
      </h2>
      {count === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">
          {t("dashboard.none")}
        </p>
      ) : (
        <ul className="divide-y">{children}</ul>
      )}
    </Card>
  );
}

export function Dashboard() {
  const { t, locale } = useI18n();
  const { docs, user } = useRepo();
  const recent = docs.slice(0, 8);
  const missing = docs.filter((doc) =>
    site.locales.some((code) => !doc.files[code]),
  );
  const drafts = docs.filter((doc) =>
    Object.values(doc.files).some((file) => file.data.status !== "published"),
  );

  return (
    <Page>
      <PageHeader
        title={`${t("dashboard.title")} · ${user.name.split(" ")[0]}`}
        subtitle={t("dashboard.subtitle")}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="lg:row-span-2">
          <Panel
            icon={GitCommitHorizontal}
            title={t("dashboard.recent")}
            count={recent.length}
          >
            {recent.map((doc) => (
              <DocRow
                key={`${doc.collection}:${doc.key}`}
                doc={doc}
                aside={
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {doc.updated?.author} ·{" "}
                    {formatDate(doc.updated?.date, locale)}
                  </span>
                }
              />
            ))}
          </Panel>
        </div>
        <Panel
          icon={Languages}
          title={t("dashboard.missing")}
          count={missing.length}
        >
          {missing.map((doc) => (
            <DocRow
              key={`${doc.collection}:${doc.key}`}
              doc={doc}
              aside={
                <span className="flex gap-1">
                  {site.locales.map((code) => (
                    <LocaleChip
                      key={code}
                      locale={code}
                      state={
                        doc.files[code]
                          ? doc.files[code].data.status === "published"
                            ? "published"
                            : "draft"
                          : "missing"
                      }
                    />
                  ))}
                </span>
              }
            />
          ))}
        </Panel>
        <Panel
          icon={FilePen}
          title={t("dashboard.drafts")}
          count={drafts.length}
        >
          {drafts.map((doc) => (
            <DocRow key={`${doc.collection}:${doc.key}`} doc={doc} />
          ))}
        </Panel>
      </div>
    </Page>
  );
}
