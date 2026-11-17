import { Monitor, RotateCcw, Smartphone, Tablet } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { RepoFile } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { renderPreview } from "@/lib/preview";
import { cn } from "@/lib/utils";

const DEVICES = [
  { id: "desktop", icon: Monitor, width: "100%" },
  { id: "tablet", icon: Tablet, width: "768px" },
  { id: "mobile", icon: Smartphone, width: "390px" },
] as const;

/**
 * The real site templates render the draft in a sandboxed iframe: no
 * scripts, no same-origin access, so content can never touch the session.
 */
export function PreviewPane({
  files,
  drafts,
  page,
}: {
  files: RepoFile[];
  drafts: Record<string, string>;
  page: { collection: string; locale: string; slug: string };
}) {
  const { t } = useI18n();
  const [device, setDevice] =
    useState<(typeof DEVICES)[number]["id"]>("desktop");
  const [html, setHtml] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      renderPreview(files, drafts, page).then(
        (result) => {
          if (!cancelled) {
            setHtml(result.html);
            setIssues(result.issues);
          }
        },
        (error: Error) => !cancelled && setIssues([error.message]),
      );
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [files, drafts, page.collection, page.locale, page.slug]);

  const width = DEVICES.find((candidate) => candidate.id === device)?.width;

  return (
    <section
      className="flex h-full min-h-[480px] flex-col overflow-hidden rounded-xl border bg-card"
      aria-label={t("preview.title")}
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{t("preview.title")}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {t("preview.note")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          onClick={() => setFrame((n) => n + 1)}
          aria-label={t("preview.reload")}
          title={t("preview.reload")}
        >
          <RotateCcw />
        </Button>
        <div className="flex rounded-md border p-0.5">
          {DEVICES.map(({ id, icon: Icon }) => (
            <Button
              key={id}
              variant={device === id ? "secondary" : "ghost"}
              size="icon-sm"
              className="size-7"
              onClick={() => setDevice(id)}
              aria-label={t(`preview.${id}`)}
              aria-pressed={device === id}
            >
              <Icon />
            </Button>
          ))}
        </div>
      </div>
      {issues.length > 0 && (
        <ul className="border-b bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-1 justify-center overflow-auto bg-muted/60 p-3">
        <iframe
          key={frame}
          title={t("preview.title")}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={html}
          style={{ width }}
          className={cn(
            "h-full min-h-[440px] rounded-md border shadow-sm transition-[width]",
            device !== "desktop" && "max-w-full",
          )}
        />
      </div>
    </section>
  );
}
