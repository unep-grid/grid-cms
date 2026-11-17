import { describe, expect, it } from "vitest";
import {
  frontmatterBlock,
  tidyMarkdown,
  unwrapSoftBreaks,
} from "../src/lib/markdown.ts";

describe("unwrapSoftBreaks", () => {
  it("joins wrapped paragraph lines", () => {
    expect(unwrapSoftBreaks("A new episode\nis developing.\n\nNext")).toBe(
      "A new episode is developing.\n\nNext",
    );
  });

  it("keeps blocks, hard breaks and code intact", () => {
    const source = [
      "# Title",
      "- one",
      "- two",
      "",
      "| a | b |",
      "| - | - |",
      "",
      "line with break  ",
      "next",
      "",
      "```",
      "code line",
      "more code",
      "```",
      "> quote",
    ].join("\n");
    expect(unwrapSoftBreaks(source)).toBe(source);
  });
});

describe("tidyMarkdown", () => {
  it("collapses blank lines outside code", () => {
    expect(tidyMarkdown("a\n\n\n\nb\n```\nx\n\n\n\ny\n```\n\n\n")).toBe(
      "a\n\nb\n```\nx\n\n\n\ny\n```\n",
    );
  });

  it("is idempotent", () => {
    const once = tidyMarkdown("a\n\n\n\nb");
    expect(tidyMarkdown(once)).toBe(once);
  });
});

it("extracts the frontmatter block", () => {
  expect(frontmatterBlock("---\na: [x, y]\n---\nbody")).toBe(
    "---\na: [x, y]\n---\n",
  );
  expect(frontmatterBlock("no frontmatter")).toBeUndefined();
});
