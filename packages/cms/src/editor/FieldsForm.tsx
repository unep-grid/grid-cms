import { ImagePlus, Pencil, X } from "lucide-react";
import { useEffect, useState } from "react";
import { MediaPicker } from "@/components/MediaPicker";
import { Button } from "@/components/ui/button";
import { Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Link } from "@/lib/router";
import { humanize, type Field } from "@/lib/schema";

/** Picks the story a page shows, among `stories/<slug>/` folders. */
function StoryField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: unknown;
  onChange: (value: string | undefined) => void;
}) {
  const { t } = useI18n();
  const [slugs, setSlugs] = useState<string[]>([]);
  useEffect(() => {
    api.files("stories").then(
      ({ files }) =>
        setSlugs(
          [...new Set(files.map((file) => file.path.split("/")[1] ?? ""))]
            .filter(Boolean)
            .sort(),
        ),
      () => setSlugs([]),
    );
  }, []);
  const slug = typeof value === "string" ? value : "";
  return (
    <div className="flex gap-2">
      <NativeSelect
        id={id}
        value={slug}
        onChange={(event) => onChange(event.target.value || undefined)}
      >
        <option value="">{t("story.none")}</option>
        {[...new Set([slug, ...slugs])].filter(Boolean).map((candidate) => (
          <option key={candidate} value={candidate}>
            {candidate}
          </option>
        ))}
      </NativeSelect>
      {slug && (
        <Button variant="outline" size="sm" className="h-9" asChild>
          <Link href={`/stories/${slug}`}>
            <Pencil />
            {t("story.edit")}
          </Link>
        </Button>
      )}
    </div>
  );
}

function toDateInput(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return typeof value === "string" ? value.slice(0, 10) : "";
}

function ImageField({
  id,
  value,
  locale,
  onChange,
}: {
  id: string;
  value: unknown;
  locale: string;
  onChange: (value: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const src = typeof value === "string" ? value : "";
  return (
    <div id={id} className="flex items-center gap-3">
      {src ? (
        <img
          src={src.replace(/\.webp$/, "-480.webp")}
          onError={(event) => {
            if (!event.currentTarget.src.endsWith(src)) {
              event.currentTarget.src = src;
            }
          }}
          alt=""
          className="h-14 w-24 rounded-md border object-cover"
        />
      ) : (
        <span className="grid h-14 w-24 place-items-center rounded-md border border-dashed text-muted-foreground">
          <ImagePlus className="size-4" />
        </span>
      )}
      <div className="flex gap-1">
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {src ? "Replace" : "Choose"}
        </Button>
        {src && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onChange(undefined)}
            aria-label="Remove image"
          >
            <X />
          </Button>
        )}
      </div>
      <MediaPicker
        open={open}
        onOpenChange={setOpen}
        locale={locale}
        imagesOnly
        onPick={(entry) => onChange(entry.src)}
      />
    </div>
  );
}

/** Frontmatter form generated from the collection's zod schema. */
export function FieldsForm({
  fields,
  data,
  locale,
  onChange,
}: {
  fields: Field[];
  data: Record<string, unknown>;
  locale: string;
  onChange: (name: string, value: unknown) => void;
}) {
  return (
    <div className="grid gap-4">
      {fields
        .filter((field) =>
          Object.entries(field.when ?? {}).every(
            ([name, expected]) => (data[name] ?? "") === expected,
          ),
        )
        .map((field) => {
          const id = `field-${field.name}`;
          const value = data[field.name];
          const label = (
            <Label htmlFor={id}>
              {humanize(field.name)}
              {field.required && <span className="text-destructive"> *</span>}
            </Label>
          );
          let control;
          switch (field.kind) {
            case "text":
              control = (
                <Textarea
                  id={id}
                  rows={3}
                  maxLength={field.maxLength}
                  value={typeof value === "string" ? value : ""}
                  onChange={(event) => onChange(field.name, event.target.value)}
                />
              );
              break;
            case "enum":
              control = (
                <NativeSelect
                  id={id}
                  value={String(value ?? "")}
                  onChange={(event) =>
                    onChange(field.name, event.target.value || undefined)
                  }
                >
                  {!field.required && <option value="">—</option>}
                  {field.options?.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </NativeSelect>
              );
              break;
            case "date":
              control = (
                <Input
                  id={id}
                  type="date"
                  value={toDateInput(value)}
                  onChange={(event) =>
                    onChange(field.name, event.target.value || undefined)
                  }
                />
              );
              break;
            case "tags":
              control = (
                <Input
                  id={id}
                  placeholder="Comma, separated"
                  value={Array.isArray(value) ? value.join(", ") : ""}
                  onChange={(event) =>
                    onChange(
                      field.name,
                      event.target.value
                        .split(",")
                        .map((item) => item.trim())
                        .filter(Boolean),
                    )
                  }
                />
              );
              break;
            case "boolean":
              control = (
                <input
                  id={id}
                  type="checkbox"
                  className="size-4"
                  checked={value === true}
                  onChange={(event) =>
                    onChange(field.name, event.target.checked)
                  }
                />
              );
              break;
            case "number":
              control = (
                <Input
                  id={id}
                  type="number"
                  value={typeof value === "number" ? value : ""}
                  onChange={(event) =>
                    onChange(
                      field.name,
                      event.target.value === ""
                        ? undefined
                        : Number(event.target.value),
                    )
                  }
                />
              );
              break;
            case "story":
              control = (
                <StoryField
                  id={id}
                  value={value}
                  onChange={(next) => onChange(field.name, next)}
                />
              );
              break;
            case "image":
              control = (
                <ImageField
                  id={id}
                  value={value}
                  locale={locale}
                  onChange={(next) => onChange(field.name, next)}
                />
              );
              break;
            default:
              control = (
                <Input
                  id={id}
                  maxLength={field.maxLength}
                  value={typeof value === "string" ? value : ""}
                  onChange={(event) => onChange(field.name, event.target.value)}
                />
              );
          }
          return (
            <div key={field.name} className="grid gap-1.5">
              {label}
              {control}
              {field.description && (
                <p className="text-xs text-muted-foreground">
                  {field.description}
                </p>
              )}
            </div>
          );
        })}
    </div>
  );
}
