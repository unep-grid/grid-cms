import { AppWindow, FileText, Globe, Signpost } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { site } from "@/lib/content";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { fieldsOf, type Field } from "@/lib/schema";

/** Page types the editor knows: each has its own editor body. */
export const KNOWN_TYPES = ["page", "story", "embed", "redirect"] as const;
export type PageType = (typeof KNOWN_TYPES)[number];

export const TYPE_ICONS: Record<string, typeof FileText> = {
  page: FileText,
  story: Globe,
  embed: AppWindow,
  redirect: Signpost,
};

const isKnown = (type: string): type is PageType =>
  (KNOWN_TYPES as readonly string[]).includes(type);

/**
 * The collection's type field (`widget: "page-type"`), if it has one: its
 * value picks the editor, and it is fixed once the page exists.
 */
export function pageTypeField(collection: string): Field | undefined {
  const config = site.collections[collection];
  return config
    ? fieldsOf(config.schema).find((field) => field.kind === "page-type")
    : undefined;
}

/** A page's type; entries without one, or of an unknown type, are pages. */
export function pageTypeOf(
  field: Field | undefined,
  data: Record<string, unknown>,
): PageType {
  const value = field ? String(data[field.name] ?? "page") : "page";
  return isKnown(value) ? value : "page";
}

export function typeLabelKey(type: string): MessageKey | undefined {
  return isKnown(type) ? (`type.${type}` as MessageKey) : undefined;
}

export function TypeBadge({ type }: { type: string }) {
  const { t } = useI18n();
  const Icon = TYPE_ICONS[type] ?? FileText;
  const key = typeLabelKey(type);
  return (
    <Badge variant={type === "page" ? "muted" : "outline"}>
      <Icon className="size-3" />
      {key ? t(key) : type}
    </Badge>
  );
}
