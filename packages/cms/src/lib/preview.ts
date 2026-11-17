import { build, fillRoute, memorySource, outputPath } from "@fxi/gridstatic";
import { api, type RepoFile } from "./api";
import { site } from "./content";

const styles = new Map<string, Promise<string>>();

function stylesheet(href: string): Promise<string> {
  let css = styles.get(href);
  if (!css) {
    const path = `public/${href.replace(/^\/+/, "")}`;
    css = api.file(path).then(
      (file) => file.content,
      () => "",
    );
    styles.set(href, css);
  }
  return css;
}

/**
 * Renders one page with the site's real templates, the repo content and
 * the unsaved drafts layered on top. Runs entirely in the browser.
 */
export async function renderPreview(
  files: RepoFile[],
  drafts: Record<string, string>,
  page: { collection: string; locale: string; slug: string },
): Promise<{ html: string; issues: string[] }> {
  const base = Object.fromEntries(
    files.map((file) => [file.path, file.content]),
  );
  const source = memorySource({ ...base, ...drafts });
  const result = await build(site, source, { drafts: true });
  const collection = site.collections[page.collection];
  if (!collection) {
    return { html: "", issues: [`Unknown collection ${page.collection}`] };
  }
  const url = fillRoute(collection.route, {
    locale: page.locale,
    slug: page.slug,
  });
  let html = result.pages.get(outputPath(url)) ?? "";

  // The preview frame has an opaque origin: inline the site's stylesheets.
  const links = [
    ...html.matchAll(/<link rel="stylesheet" href="(\/[^"]+)"\/?>/g),
  ];
  for (const link of links) {
    const css = (await stylesheet(link[1] ?? "")).replace(
      /<\/style/gi,
      "<\\/style",
    );
    html = html.replace(link[0], `<style>${css}</style>`);
  }
  // Links would navigate the frame away from the preview. Targeting a new
  // window inside a sandbox without `allow-popups` makes them inert.
  html = html.replace(/<head>/i, '<head><base target="_blank">');

  const issues = result.issues
    .filter((issue) => Object.keys(drafts).includes(issue.path))
    .map((issue) => issue.message);
  return { html, issues };
}
