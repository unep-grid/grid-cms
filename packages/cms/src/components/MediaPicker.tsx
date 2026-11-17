import { useState } from "react";
import { DropZone, MediaThumb } from "@/components/MediaGrid";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import type { MediaEntry } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useRepo } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Pick or upload an image; alt text is asked for in the content language. */
export function MediaPicker({
  open,
  onOpenChange,
  locale,
  onPick,
  imagesOnly = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: string;
  onPick: (entry: MediaEntry, alt: string) => void;
  imagesOnly?: boolean;
}) {
  const { t } = useI18n();
  const { media } = useRepo();
  const [selected, setSelected] = useState<MediaEntry>();
  const [alt, setAlt] = useState("");
  const items = media.filter(
    (entry) => !imagesOnly || entry.type.startsWith("image/"),
  );

  const choose = (entry: MediaEntry) => {
    setSelected(entry);
    setAlt(entry.alt[locale] ?? "");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setSelected(undefined);
        }
      }}
    >
      <DialogContent title={t("media.pick")} className="max-w-2xl">
        <DropZone compact onUploaded={choose} />
        <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {items.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => choose(entry)}
                aria-pressed={selected?.id === entry.id}
                className={cn(
                  "block aspect-[4/3] w-full overflow-hidden rounded-md border-2 border-transparent cursor-pointer",
                  selected?.id === entry.id && "border-highlight",
                )}
              >
                <MediaThumb entry={entry} />
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <div className="grid gap-1.5">
            <Label htmlFor="pick-alt">
              {t("editor.imageAlt")} · {locale.toUpperCase()}
            </Label>
            <Input
              id="pick-alt"
              value={alt}
              onChange={(event) => setAlt(event.target.value)}
            />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={!selected}
            onClick={() => {
              if (selected) {
                onPick(selected, alt);
                onOpenChange(false);
                setSelected(undefined);
              }
            }}
          >
            {t("media.insert")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
