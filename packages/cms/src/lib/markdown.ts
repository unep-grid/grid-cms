/**
 * Markdown normalization around the visual editor, so a save produces a
 * small, stable diff.
 */

const FENCE = /^\s*(```|~~~)/;
/** Lines that start a block, or must stay on their own line. */
const BLOCK_START =
  /^\s*(#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\||```|~~~|<|!\[|---|\*\*\*|___|\s{4})/;

function splitFences(markdown: string): { text: string; code: boolean }[] {
  const parts: { text: string; code: boolean }[] = [];
  let buffer: string[] = [];
  let inCode = false;
  for (const line of markdown.split("\n")) {
    if (FENCE.test(line)) {
      if (!inCode) {
        parts.push({ text: buffer.join("\n"), code: false });
        buffer = [line];
        inCode = true;
      } else {
        buffer.push(line);
        parts.push({ text: buffer.join("\n"), code: true });
        buffer = [];
        inCode = false;
      }
      continue;
    }
    buffer.push(line);
  }
  parts.push({ text: buffer.join("\n"), code: inCode });
  return parts;
}

/**
 * Joins soft-wrapped paragraph lines. They render as a space anyway, and the
 * editor would otherwise turn them into hard line breaks.
 */
export function unwrapSoftBreaks(markdown: string): string {
  return splitFences(markdown)
    .map(({ text, code }) => {
      if (code) {
        return text;
      }
      const out: string[] = [];
      for (const line of text.split("\n")) {
        const previous = out.at(-1);
        const joinable =
          previous !== undefined &&
          previous.trim() !== "" &&
          line.trim() !== "" &&
          !BLOCK_START.test(line) &&
          !BLOCK_START.test(previous) &&
          !/( {2}|\\)$/.test(previous);
        if (joinable) {
          out[out.length - 1] = `${previous.trimEnd()} ${line.trim()}`;
        } else {
          out.push(line);
        }
      }
      return out.join("\n");
    })
    .join("\n");
}

/** Collapses runs of blank lines and trailing spaces outside code. */
export function tidyMarkdown(markdown: string): string {
  const tidy = splitFences(markdown)
    .map(({ text, code }) => (code ? text : text.replace(/\n{3,}/g, "\n\n")))
    .join("\n");
  return `${tidy.trim()}\n`;
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;

/** The original frontmatter block, to keep it byte for byte when unchanged. */
export function frontmatterBlock(raw: string): string | undefined {
  return FRONTMATTER.exec(raw)?.[0];
}
