import { CloudUpload, FileText, Map as MapIcon } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { ApiError, api, type MediaEntry } from "@/lib/api";
import { formatBytes, useI18n } from "@/lib/i18n";
import { useRepo } from "@/lib/store";
import { uploadFile, variantSrc } from "@/lib/upload";
import { cn } from "@/lib/utils";

const IMAGE_ACCEPT =
  "image/jpeg,image/png,image/webp,image/avif,image/tiff,image/svg+xml";
const ANY_ACCEPT = `${IMAGE_ACCEPT},application/pdf,.geojson`;

export const isImage = (entry: MediaEntry) => entry.type.startsWith("image/");

/** Uploads files with progress toasts; returns the stored entries. */
export function useUpload() {
  const { t } = useI18n();
  const { refreshMedia, status, watchBuild } = useRepo();
  const [busy, setBusy] = useState(0);

  const upload = async (
    files: FileList | File[],
    options: { imagesOnly?: boolean } = {},
  ): Promise<MediaEntry[]> => {
    const entries: MediaEntry[] = [];
    for (const file of Array.from(files)) {
      if (options.imagesOnly && !file.type.startsWith("image/")) {
        toast.error(file.name, { description: t("media.imagesOnly") });
        continue;
      }
      setBusy((count) => count + 1);
      const id = toast.loading(t("media.uploading", { name: file.name }));
      try {
        const { entry, prepared } = await uploadFile(file);
        const reduced =
          prepared.blob.size < prepared.originalSize
            ? ` · ${t("media.reduced", { from: formatBytes(prepared.originalSize), to: formatBytes(prepared.blob.size) })}`
            : "";
        toast.success(t("media.uploaded", { name: file.name }), {
          id,
          description: `${entry.width ? `${entry.width}×${entry.height} · ` : ""}${formatBytes(entry.size)}${reduced}`,
        });
        entries.push(entry);
      } catch (error) {
        toast.error(file.name, {
          id,
          description:
            error instanceof ApiError ? error.message : String(error),
        });
      } finally {
        setBusy((count) => count - 1);
      }
    }
    if (entries.length > 0) {
      await refreshMedia();
      if (status) {
        const next = await api.status().catch(() => undefined);
        if (next) {
          watchBuild(next.head);
        }
      }
    }
    return entries;
  };

  return { upload, busy };
}

export function DropZone({
  onUploaded,
  compact,
  imagesOnly,
}: {
  onUploaded?: (entry: MediaEntry) => void;
  compact?: boolean;
  imagesOnly?: boolean;
}) {
  const { t } = useI18n();
  const { upload: send, busy } = useUpload();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const upload = async (files: FileList | File[]) => {
    const entries = await send(files, { imagesOnly });
    entries.forEach((entry) => onUploaded?.(entry));
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void upload(event.dataTransfer.files);
  };

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn(
        "flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed text-center text-sm text-muted-foreground transition-colors",
        compact ? "px-4 py-5" : "px-6 py-10",
        over && "border-highlight bg-highlight/5",
      )}
    >
      <CloudUpload
        className={cn(
          "text-foreground",
          compact ? "size-6" : "size-8",
          busy > 0 && "animate-pulse",
        )}
      />
      <p>{t(imagesOnly ? "media.dropImages" : "media.drop")}</p>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="font-medium text-highlight underline-offset-2 hover:underline cursor-pointer"
      >
        {t("media.browse")}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={imagesOnly ? IMAGE_ACCEPT : ANY_ACCEPT}
        className="hidden"
        onChange={(event) => {
          if (event.target.files) {
            void upload(event.target.files);
          }
          event.target.value = "";
        }}
      />
    </div>
  );
}

export function MediaThumb({
  entry,
  className,
}: {
  entry: MediaEntry;
  className?: string;
}) {
  if (entry.type.startsWith("image/")) {
    return (
      <img
        src={entry.type === "image/webp" ? variantSrc(entry) : entry.src}
        alt={entry.alt.en ?? ""}
        loading="lazy"
        className={cn("size-full object-cover", className)}
      />
    );
  }
  const Icon = entry.type === "application/geo+json" ? MapIcon : FileText;
  return (
    <span
      className={cn(
        "grid size-full place-items-center bg-muted text-muted-foreground",
        className,
      )}
    >
      <span className="flex flex-col items-center gap-1 text-xs">
        <Icon className="size-6" />
        {entry.src.split(".").pop()?.toUpperCase()}
      </span>
    </span>
  );
}
