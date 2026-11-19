import type { z } from "zod";

/** A form field derived from a collection's zod schema. */
export interface Field {
  name: string;
  kind:
    | "string"
    | "text"
    | "enum"
    | "date"
    | "tags"
    | "boolean"
    | "number"
    | "image"
    | "page-type";
  required: boolean;
  options?: string[];
  maxLength?: number;
  description?: string;
  /** Shown only when other fields hold these values, e.g. `{ type: "embed" }`. */
  when?: Record<string, string>;
}

/** Edited elsewhere in the editor (title bar, publish box, hidden). */
const SPECIAL = new Set(["title", "status", "translationKey"]);

interface Internals {
  _zod: {
    def: {
      type: string;
      innerType?: z.ZodType;
      shape?: Record<string, z.ZodType>;
      entries?: Record<string, string>;
      element?: z.ZodType;
      in?: z.ZodType;
    };
    bag?: { maxLength?: number };
  };
  meta?: () => Record<string, unknown> | undefined;
}

const internals = (schema: z.ZodType) => schema as unknown as Internals;

function unwrap(schema: z.ZodType) {
  let current = schema;
  let required = true;
  let meta: Record<string, unknown> = {};
  for (let depth = 0; depth < 10; depth += 1) {
    meta = { ...internals(current).meta?.(), ...meta };
    const def = internals(current)._zod.def;
    if (
      def.type === "optional" ||
      def.type === "nullable" ||
      def.type === "default"
    ) {
      required = required && def.type !== "optional" && def.type !== "nullable";
      if (def.type === "default") {
        required = false;
      }
      current = def.innerType as z.ZodType;
      continue;
    }
    if (def.type === "pipe" && def.in) {
      current = def.in;
      continue;
    }
    break;
  }
  return { schema: current, required, meta };
}

export function fieldsOf(schema: z.ZodType): Field[] {
  const def = internals(schema)._zod.def;
  if (def.type !== "object" || !def.shape) {
    return [];
  }
  const fields: Field[] = [];
  for (const [name, member] of Object.entries(def.shape)) {
    if (SPECIAL.has(name)) {
      continue;
    }
    const { schema: inner, required, meta } = unwrap(member);
    const innerDef = internals(inner)._zod.def;
    const description =
      typeof meta.description === "string" ? meta.description : undefined;
    const when =
      meta.when && typeof meta.when === "object"
        ? (meta.when as Record<string, string>)
        : undefined;
    const base = { name, required, description, when };
    if (meta.widget === "page-type") {
      // Picked when the page is created, fixed after: never a form field.
      fields.push({
        ...base,
        kind: "page-type",
        options: Object.values(innerDef.entries ?? {}),
      });
    } else if (meta.widget === "image") {
      fields.push({ ...base, kind: "image" });
    } else if (innerDef.type === "string") {
      const maxLength = internals(inner)._zod.bag?.maxLength;
      fields.push({
        ...base,
        kind: maxLength !== undefined && maxLength > 120 ? "text" : "string",
        maxLength,
      });
    } else if (innerDef.type === "enum") {
      fields.push({
        ...base,
        kind: "enum",
        options: Object.values(innerDef.entries ?? {}),
      });
    } else if (innerDef.type === "date") {
      fields.push({ ...base, kind: "date" });
    } else if (innerDef.type === "array") {
      fields.push({ ...base, kind: "tags" });
    } else if (innerDef.type === "boolean") {
      fields.push({ ...base, kind: "boolean" });
    } else if (innerDef.type === "number") {
      fields.push({ ...base, kind: "number" });
    }
  }
  return fields;
}

export function humanize(name: string): string {
  const spaced = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Validates frontmatter; returns `field: message` lines. */
export function validate(
  schema: z.ZodType,
  data: Record<string, unknown>,
): string[] {
  const result = schema.safeParse(data);
  if (result.success) {
    return [];
  }
  return result.error.issues.map(
    (issue) => `${issue.path.join(".") || "frontmatter"}: ${issue.message}`,
  );
}
