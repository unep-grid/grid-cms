import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/common";
import { DropZone, MediaThumb } from "@/components/MediaGrid";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import { api, type MediaEntry } from "@/lib/api";
import { LOCALE_NAMES, site } from "@/lib/content";
import { formatBytes, formatDate, useI18n } from "@/lib/i18n";
import { useRepo } from "@/lib/store";

export function markdownFor(entry: MediaEntry, locale: string): string {
  const alt = (
    entry.alt[locale] ??
    entry.alt[site.defaultLocale] ??
    ""
  ).replace(/[[\]]/g, "");
  return entry.type.startsWith("image/")
    ? `![${alt}](${entry.src})`
    : `[${entry.name}](${entry.src})`;
}

function MediaDetails({
  entry,
  onClose,
}: {
  entry: MediaEntry;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { refreshMedia } = useRepo();
  const [alt, setAlt] = useState<Record<string, string>>(entry.alt);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api.describeMedia(entry.id, alt);
      await refreshMedia();
      onClose();
    } catch (error) {
      toast.error(String((error as Error).message));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-lg border bg-muted">
        <div className="aspect-video">
          <MediaThumb entry={entry} className="object-contain" />
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        <dt className="text-muted-foreground">File</dt>
        <dd className="truncate font-mono">{entry.src}</dd>
        {entry.width && (
          <>
            <dt className="text-muted-foreground">Size</dt>
            <dd>
              {entry.width}×{entry.height} · {formatBytes(entry.size)} ·{" "}
              {entry.variants.length + 1} sizes
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">Uploaded</dt>
        <dd>
          {formatDate(entry.uploadedAt, locale)} · @{entry.uploadedBy}
        </dd>
      </dl>
      {site.locales.map((code) => (
        <div key={code} className="grid gap-1.5">
          <Label htmlFor={`alt-${code}`}>
            {t("media.alt")} · {LOCALE_NAMES[code] ?? code}
          </Label>
          <Input
            id={`alt-${code}`}
            value={alt[code] ?? ""}
            onChange={(event) => setAlt({ ...alt, [code]: event.target.value })}
          />
        </div>
      ))}
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(
              markdownFor({ ...entry, alt }, locale),
            );
            setCopied(true);
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? t("media.copied") : t("media.copy")}
        </Button>
        <Button onClick={save} disabled={saving}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

export function MediaLibrary() {
  const { t } = useI18n();
  const { media } = useRepo();
  const [selected, setSelected] = useState<MediaEntry>();

  return (
    <Page>
      <PageHeader
        crumbs={[{ label: t("nav.media") }]}
        title={t("media.title")}
        subtitle={t("media.subtitle")}
      />
      <DropZone />
      {media.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("media.empty")}
        </p>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {media.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => setSelected(entry)}
                className="group block w-full overflow-hidden rounded-lg border bg-card text-left hover:border-foreground/40 cursor-pointer"
              >
                <span className="block aspect-[4/3] overflow-hidden">
                  <MediaThumb
                    entry={entry}
                    className="transition-transform group-hover:scale-[1.03]"
                  />
                </span>
                <span className="block truncate px-2 py-1.5 text-xs">
                  {entry.name}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => !open && setSelected(undefined)}
      >
        {selected && (
          <DialogContent title={selected.name}>
            <MediaDetails
              entry={selected}
              onClose={() => setSelected(undefined)}
            />
          </DialogContent>
        )}
      </Dialog>
    </Page>
  );
}
