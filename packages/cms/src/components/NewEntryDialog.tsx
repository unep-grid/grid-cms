import { useEffect, useState, type FormEvent } from "react";
import {
  KNOWN_TYPES,
  TYPE_ICONS,
  pageTypeField,
  typeLabelKey,
} from "@/components/PageType";
import { Button } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import { LOCALE_NAMES, site, slugify } from "@/lib/content";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { useRepo } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Nothing is committed here: the editor opens on an unsaved draft and the
 * first save creates the file.
 */
export function NewEntryDialog({
  collection,
  open,
  onOpenChange,
}: {
  collection: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, locale: uiLocale } = useI18n();
  const { docs } = useRepo();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [locale, setLocale] = useState(
    site.locales.includes(uiLocale) ? uiLocale : site.defaultLocale,
  );
  const typeField = pageTypeField(collection);
  // The types this collection allows that have an editor.
  const types = KNOWN_TYPES.filter((type) =>
    typeField?.options?.includes(type),
  );
  const [type, setType] = useState<string>("page");

  useEffect(() => {
    if (!slugEdited) {
      setSlug(slugify(title));
    }
  }, [title, slugEdited]);

  const taken = docs.some(
    (doc) =>
      doc.collection === collection &&
      (doc.key === slug ||
        Object.values(doc.files).some((file) => file.slug === slug)),
  );
  const valid =
    title.trim() !== "" && /^[a-z0-9][a-z0-9-]*$/.test(slug) && !taken;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const params = new URLSearchParams({ new: locale, title: title.trim() });
    if (types.length > 0) {
      params.set("type", type);
    }
    onOpenChange(false);
    setTitle("");
    setSlugEdited(false);
    setType("page");
    navigate(`/content/${collection}/${slug}?${params}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("new.title")} description={t("new.description")}>
        <form onSubmit={submit} className="grid gap-4">
          {types.length > 0 && (
            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-[13px] font-medium">
                {t("new.field.type")}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {types.map((option) => {
                  const Icon = TYPE_ICONS[option];
                  const key = typeLabelKey(option);
                  return (
                    <label
                      key={option}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm hover:bg-accent/50 has-focus-visible:ring-2 has-focus-visible:ring-ring",
                        type === option && "border-foreground bg-accent/50",
                      )}
                    >
                      <input
                        type="radio"
                        name="new-type"
                        value={option}
                        checked={type === option}
                        onChange={() => setType(option)}
                        className="sr-only"
                      />
                      {Icon && (
                        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="grid gap-0.5">
                        <span className="font-medium">
                          {key ? t(key) : option}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {t(`type.${option}.hint` as MessageKey)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("new.typeFixed")}
              </p>
            </fieldset>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="new-title">{t("new.field.title")}</Label>
            <Input
              id="new-title"
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-slug">{t("new.field.slug")}</Label>
            <Input
              id="new-slug"
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(slugify(event.target.value));
              }}
              className="font-mono text-[13px]"
              aria-invalid={taken}
            />
            {taken && (
              <p className="text-xs text-destructive">{t("new.exists")}</p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-locale">{t("list.languages")}</Label>
            <NativeSelect
              id="new-locale"
              value={locale}
              onChange={(event) => setLocale(event.target.value)}
            >
              {site.locales.map((code) => (
                <option key={code} value={code}>
                  {LOCALE_NAMES[code] ?? code}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!valid}>
              {t("new.create")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
