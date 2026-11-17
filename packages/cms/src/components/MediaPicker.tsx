import { useState } from "react";
import { DropZone, MediaThumb, isImage } from "@/components/MediaGrid";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import type { MediaEntry } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useRepo } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Pick or upload media. Images ask for alt text, other files (PDF, GeoJSON)
 * for link text, both in the content language.
 */
export function MediaPicker({
  open,
  onOpenChange,
  locale,
  onPick,
  imagesOnly = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: string;
  onPick: (entry: MediaEntry, text: string) => void;
  imagesOnly?: boolean;
}) {
  const { t } = useI18n();
  const { media } = useRepo();
  const [selected, setSelected] = useState<MediaEntry>();
  const [text, setText] = useState("");
  const items = media.filter((entry) => !imagesOnly || isImage(entry));

  const choose = (entry: MediaEntry) => {
    setSelected(entry);
    setText(entry.alt[locale] ?? (isImage(entry) ? "" : entry.name));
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
      <DialogContent
        title={t(imagesOnly ? "media.pick" : "media.pickAny")}
        className="max-w-2xl"
      >
        <DropZone compact imagesOnly={imagesOnly} onUploaded={choose} />
        <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {items.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => choose(entry)}
                aria-pressed={selected?.id === entry.id}
                title={entry.name}
                className={cn(
                  "block w-full overflow-hidden rounded-md border-2 border-transparent text-left cursor-pointer",
                  selected?.id === entry.id && "border-highlight",
                )}
              >
                <span className="block aspect-[4/3]">
                  <MediaThumb entry={entry} />
                </span>
                {!isImage(entry) && (
                  <span className="block truncate bg-muted px-1.5 py-1 text-[11px]">
                    {entry.name}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <div className="grid gap-1.5">
            <Label htmlFor="pick-text">
              {t(isImage(selected) ? "editor.imageAlt" : "media.linkText")} ·{" "}
              {locale.toUpperCase()}
            </Label>
            <Input
              id="pick-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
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
                onPick(selected, text);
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
