import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import site from "../../../examples/site/gridcms.config.ts";
import { storyFolder } from "../../../examples/site/stories.ts";
import {
  build,
  fillRoute,
  memorySource,
  outputPath,
  splitFrontmatter,
} from "../src/index.ts";
import { fsSource } from "../src/node.ts";

const root = fileURLToPath(new URL("../../../examples/site/", import.meta.url));

describe("build (example site)", async () => {
  const result = await build(site, fsSource(root));
  const page = (file: string) => {
    const html = result.pages.get(file);
    expect(html, file).toBeDefined();
    return html ?? "";
  };

  it("reports no issues", () => {
    expect(result.issues).toEqual([]);
  });

  it("renders entries, indexes, redirect and sitemap", () => {
    expect([...result.pages.keys()].sort()).toEqual([
      "en/2026-11-planet/index.html",
      "en/about/index.html",
      "en/index.html",
      "en/news/el-nino-returns/index.html",
      "en/news/index.html",
      "en/stories/index.html",
      "fr/2026-11-planet/index.html",
      "fr/about/index.html",
      "fr/index.html",
      "fr/news/index.html",
      "fr/news/le-retour-d-el-nino/index.html",
      "fr/stories/index.html",
      "index.html",
      "sitemap.xml",
    ]);
    expect(page("index.html")).toContain('url=/en/"');
    expect(page("sitemap.xml")).toContain(
      "<loc>https://next.unepgrid.ch/fr/news/le-retour-d-el-nino/</loc>",
    );
  });

  it("excludes drafts unless asked", async () => {
    expect(result.entries.some((e) => e.data.status === "draft")).toBe(false);
    expect(page("en/news/index.html")).not.toContain("land cover");
    const preview = await build(site, fsSource(root), { drafts: true });
    expect(preview.pages.has("en/news/land-cover-map/index.html")).toBe(true);
  });

  it("links translations by translationKey or slug", () => {
    const article = page("en/news/el-nino-returns/index.html");
    expect(article).toContain(
      'hreflang="fr" href="/fr/news/le-retour-d-el-nino/"',
    );
    expect(page("fr/about/index.html")).toContain(
      'hreflang="en" href="/en/about/"',
    );
  });

  it("renders GFM and drops unsafe content", () => {
    const article = page("en/news/el-nino-returns/index.html");
    expect(article).toContain("<table>");
    expect(article).toContain('<a href="https://unepgrid.ch">safe link</a>');
    expect(article).not.toContain("<script");
    expect(article).not.toContain("javascript:");
  });

  it("is deterministic", async () => {
    const again = await build(site, fsSource(root));
    expect([...again.pages]).toEqual([...result.pages]);
  });

  it("matches the article snapshot", () => {
    expect(page("en/news/el-nino-returns/index.html")).toMatchSnapshot();
  });

  it("renders an embedded story as static HTML plus the island", () => {
    const home = page("fr/index.html");
    // The island marker, its folder and the boot script.
    expect(home).toContain('data-island="story"');
    expect(home).toContain('data-src="/stories/2026-11-planet/"');
    expect(home).toContain('<script type="module" src="/islands/boot.js">');
    // Prelude: no number, the page heading. Then numbered scenes.
    expect(home).toMatch(/class="story-scene is-prelude" id="home"><h1>/);
    expect(home).toMatch(
      /id="el_nino"><p class="story-kicker"><span class="story-number">01<\/span>/,
    );
    // French text, and every scene id as an anchor.
    expect(home).toContain("El Niño monte en puissance");
    // An inline link of the text is a link, not Markdown.
    expect(home).toMatch(
      /notre <a href="https:\/\/app\.mapx\.org\/[^"]*" rel="noopener noreferrer">carte narrative<\/a> consacrée/,
    );
    expect(home).not.toContain("](https://");
    for (const id of ["home", "el_nino", "walker", "ozone"]) {
      expect(home).toContain(`id="${id}"`);
    }
    // A standard page has no island.
    expect(page("en/about/index.html")).not.toContain("data-island");
  });

  it("renders the chosen home page at /{locale}/, its own URL redirects", () => {
    // content/site.json picks the story page as the home page.
    expect(page("fr/index.html")).toContain('data-island="story"');
    expect(page("fr/2026-11-planet/index.html")).toContain(
      'http-equiv="refresh" content="0; url=/fr/"',
    );
    // Links follow: the Stories list and the translations point at the root.
    expect(page("fr/stories/index.html")).toMatch(
      /<main>.*?<li>.*?<a [^>]*href="\/fr\/"/,
    );
    expect(page("fr/index.html")).toContain('hreflang="en" href="/en/"');
    // Redirects stay out of the sitemap.
    expect(page("sitemap.xml")).not.toContain("2026-11-planet");
    expect(page("sitemap.xml")).toContain(
      "<loc>https://next.unepgrid.ch/fr/</loc>",
    );
  });

  it("ships the files of published stories only", () => {
    expect(site.assets?.(result.entries)).toEqual([
      "stories/2026-11-planet",
      "stories/2026-11-planet",
    ]);
    const drafts = result.entries.map((entry) => ({
      ...entry,
      extra: undefined,
    }));
    expect(site.assets?.(drafts)).toEqual([]);
  });
});

describe("stories", () => {
  it("reports a broken story without rendering its page", async () => {
    const source = memorySource(
      {
        "content/pages/en/broken.md":
          "---\ntitle: Broken\nstatus: published\ntype: story\n---\n",
      },
      fsSource(root),
    );
    const { issues, pages } = await build(site, source);
    expect(issues).toEqual([
      expect.objectContaining({
        path: "content/pages/en/broken.md",
        message: expect.stringMatching(/stories\/broken\/(story|views)\.json/),
      }),
    ]);
    expect(pages.has("en/broken/index.html")).toBe(false);
  });

  it("keeps a story under the page key: translationKey, else slug", () => {
    expect(storyFolder({ slug: "planete", data: {} })).toBe("planete");
    expect(
      storyFolder({
        slug: "planete",
        data: { translationKey: "2026-11-planet" },
      }),
    ).toBe("2026-11-planet");
  });
});

describe("page types", () => {
  const page = (frontmatter: string) =>
    memorySource(
      {
        "content/pages/en/x.md": `---\ntitle: X\nstatus: published\n${frontmatter}\n---\n`,
      },
      fsSource(root),
    );

  it("frames an allowed app, sandboxed", async () => {
    const { issues, pages } = await build(
      site,
      page(
        "type: embed\nembed: https://app.mapx.org/?views=abc\nembedHeight: 600",
      ),
    );
    expect(issues).toEqual([]);
    const html = pages.get("en/x/index.html") ?? "";
    expect(html).toContain('src="https://app.mapx.org/?views=abc"');
    expect(html).toContain("sandbox=");
    expect(html).toContain("height:600px");
  });

  it.each([
    ["another host", "type: embed\nembed: https://evil.example/"],
    ["http", "type: embed\nembed: http://app.mapx.org/"],
    ["no address", "type: embed"],
    ["a story page without its story", "type: story"],
    ["a redirect without a target", "type: redirect"],
    [
      "a protocol-relative redirect",
      "type: redirect\nredirect: //evil.example/",
    ],
    ["an http redirect", "type: redirect\nredirect: http://example.org/"],
    [
      "a scheme-relative redirect",
      "type: redirect\nredirect: https:example.org",
    ],
    ["a backslash redirect", "type: redirect\nredirect: '/\\evil.example'"],
    ["a script redirect", "type: redirect\nredirect: 'javascript:alert(1)'"],
  ])("refuses %s", async (_name, frontmatter) => {
    const { issues, pages } = await build(site, page(frontmatter));
    expect(issues.map((issue) => issue.path)).toEqual([
      "content/pages/en/x.md",
    ]);
    expect(pages.has("en/x/index.html")).toBe(false);
  });

  it("shows the body of a plain page only", async () => {
    const withBody = (frontmatter: string) =>
      memorySource(
        {
          "content/pages/en/x.md": `---\ntitle: X\nstatus: published\n${frontmatter}\n---\nBody text.`,
        },
        fsSource(root),
      );
    const plain = await build(site, withBody("type: page"));
    expect(plain.pages.get("en/x/index.html")).toContain("Body text.");
    const embed = await build(
      site,
      withBody("type: embed\nembed: https://app.mapx.org/"),
    );
    expect(embed.pages.get("en/x/index.html")).not.toContain("Body text.");
  });

  it.each([
    ["a site path", "/en/about/"],
    ["an https address", "https://unepgrid.ch/?a=1&b=2"],
  ])("redirects to %s, outside the sitemap", async (_name, target) => {
    const { issues, pages } = await build(
      site,
      page(`type: redirect\nredirect: "${target}"`),
    );
    expect(issues).toEqual([]);
    const html = pages.get("en/x/index.html") ?? "";
    const escaped = target.replace(/&/g, "&#38;");
    expect(html).toContain(`http-equiv="refresh" content="0; url=${escaped}"`);
    expect(html).not.toContain("<header");
    expect(pages.get("sitemap.xml")).not.toContain("/en/x/");
  });

  it("refuses a redirect as the home page", async () => {
    const source = memorySource(
      {
        "content/site.json": '{ "home": "x" }',
        "content/pages/en/x.md":
          "---\ntitle: X\nstatus: published\ntype: redirect\nredirect: /en/about/\n---\n",
      },
      fsSource(root),
    );
    const { issues } = await build(site, source);
    expect(issues).toEqual([
      expect.objectContaining({
        path: "content/site.json",
        message: expect.stringMatching(/redirect/),
      }),
    ]);
  });

  it("reports a home page that does not exist", async () => {
    const source = memorySource(
      { "content/site.json": '{ "home": "nowhere" }' },
      fsSource(root),
    );
    const { issues } = await build(site, source);
    expect(issues).toEqual([
      expect.objectContaining({
        path: "content/site.json",
        message: expect.stringMatching(/nowhere/),
      }),
    ]);
  });
});

describe("drafts layered over the repo (editor preview)", () => {
  it("renders an unsaved edit on top of the files on disk", async () => {
    const draft = memorySource(
      {
        "content/pages/en/about.md":
          "---\ntitle: About (edited)\nstatus: published\n---\nNew text.",
      },
      fsSource(root),
    );
    const result = await build(site, draft);
    expect(result.pages.get("en/about/index.html")).toContain("About (edited)");
    expect(result.pages.get("fr/about/index.html")).toContain("À propos");
  });
});

describe("validation", () => {
  it("reports schema, path and locale issues without throwing", async () => {
    const source = memorySource({
      "content/news/en/no-title.md": "---\nstatus: published\n---\nx",
      "content/news/en/Bad_Slug.md": "---\ntitle: x\n---\n",
      "content/news/de/hallo.md": "---\ntitle: x\n---\n",
      "content/news/en/broken.md": "---\ntitle: [unclosed\n---\n",
    });
    const { issues } = await build(site, source);
    const byPath = Object.fromEntries(issues.map((i) => [i.path, i.message]));
    expect(byPath["content/news/en/no-title.md"]).toMatch(/^title:/);
    expect(byPath["content/news/en/Bad_Slug.md"]).toMatch(/lowercase slug/);
    expect(byPath["content/news/de/hallo.md"]).toMatch(/Unknown locale/);
    expect(byPath["content/news/en/broken.md"]).toBeDefined();
  });

  it("flags two files of the same locale sharing a translationKey", async () => {
    const source = memorySource({
      "content/pages/en/a.md":
        "---\ntitle: A\nstatus: published\ntranslationKey: k\n---\n",
      "content/pages/en/b.md":
        "---\ntitle: B\nstatus: published\ntranslationKey: k\n---\n",
    });
    const { issues } = await build(site, source);
    expect(
      issues.some((i) => i.message.startsWith("Duplicate en translation")),
    ).toBe(true);
  });
});

describe("helpers", () => {
  it("fills routes and maps URLs to files", () => {
    expect(
      fillRoute("/{locale}/news/{slug}/", { locale: "fr", slug: "x" }),
    ).toBe("/fr/news/x/");
    expect(() => fillRoute("/{locale}/{slug}/", { locale: "fr" })).toThrow(
      /slug/,
    );
    expect(outputPath("/")).toBe("index.html");
    expect(outputPath("/en/news/")).toBe("en/news/index.html");
    expect(outputPath("/sitemap.xml")).toBe("sitemap.xml");
  });

  it("splits frontmatter and rejects non-mapping YAML", () => {
    expect(splitFrontmatter("---\na: 1\n---\nbody")).toEqual({
      data: { a: 1 },
      body: "body",
    });
    expect(splitFrontmatter("no frontmatter")).toEqual({
      data: {},
      body: "no frontmatter",
    });
    expect(() => splitFrontmatter("---\n- a\n---\n")).toThrow(/mapping/);
  });

  it("keeps fsSource inside the site root", async () => {
    await expect(fsSource(root).read("../../package.json")).rejects.toThrow(
      /escapes/,
    );
  });
});

describe("buildToDisk", () => {
  it("keeps the previous output when the build has issues", async () => {
    const { mkdtemp, cp, readFile, writeFile, rm } = await import(
      "node:fs/promises"
    );
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { buildToDisk } = await import("../src/node.ts");
    const dir = await mkdtemp(join(tmpdir(), "gridstatic-"));
    try {
      for (const folder of ["content", "stories"]) {
        await cp(join(root, folder), join(dir, folder), { recursive: true });
      }
      const good = await buildToDisk(site, { root: dir, outDir: "dist" });
      expect(good.issues).toEqual([]);
      // The published story's files ship with the pages.
      await readFile(join(dir, "dist/stories/2026-11-planet/story.json"));
      await readFile(join(dir, "dist/stories/2026-11-planet/data/nino.json"));
      const live = await readFile(
        join(dir, "dist/en/about/index.html"),
        "utf8",
      );
      await writeFile(
        join(dir, "content/pages/en/about.md"),
        "---\nstatus: published\n---\nno title",
      );
      const bad = await buildToDisk(site, { root: dir, outDir: "dist" });
      expect(bad.issues.length).toBeGreaterThan(0);
      expect(
        await readFile(join(dir, "dist/en/about/index.html"), "utf8"),
      ).toBe(live);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
