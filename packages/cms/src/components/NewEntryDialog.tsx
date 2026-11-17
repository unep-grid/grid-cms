import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import { LOCALE_NAMES, site, slugify } from "@/lib/content";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { useRepo } from "@/lib/store";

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
    onOpenChange(false);
    setTitle("");
    setSlugEdited(false);
    navigate(`/content/${collection}/${slug}?${params}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("new.title")} description={t("new.description")}>
        <form onSubmit={submit} className="grid gap-4">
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
