import { parse as parseYaml } from "yaml";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export interface ParsedFile {
  data: Record<string, unknown>;
  body: string;
}

export function splitFrontmatter(source: string): ParsedFile {
  const match = FRONTMATTER.exec(source);
  if (!match) {
    return { data: {}, body: source };
  }
  const data: unknown = parseYaml(match[1] ?? "");
  if (data !== null && (typeof data !== "object" || Array.isArray(data))) {
    throw new Error("Frontmatter must be a YAML mapping");
  }
  return {
    data: (data ?? {}) as Record<string, unknown>,
    body: source.slice(match[0].length),
  };
}

// Raw HTML in Markdown is dropped (no allowDangerousHtml), then the HTML
// tree is sanitized: content can never inject scripts or handlers.
const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize)
  .use(rehypeStringify);

export async function markdownToHtml(markdown: string): Promise<string> {
  return String(await processor.process(markdown));
}
