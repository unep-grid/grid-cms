// Tiny, loaded on every story page. The heavy story bundle (projversor,
// WebGL) loads only when it can run: JS, WebGL2, no reduced motion and no
// `?fallback`. Otherwise the static story stays: nothing else happens.
const sections = document.querySelectorAll<HTMLElement>(
  '[data-island="story"]',
);

function webgl2(): boolean {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}

/** A file next to this script; plain string work, so bundlers leave it. */
const sibling = (name: string) =>
  import.meta.url.replace(/[^/]*(\?.*)?$/, name);

const canRun =
  sections.length > 0 &&
  !new URLSearchParams(location.search).has("fallback") &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches &&
  webgl2();

if (canRun) {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = sibling("story.css");
  document.head.append(css);
  import(/* @vite-ignore */ sibling("story.js")).then(
    (island: { mount(section: HTMLElement): Promise<void> }) => {
      sections.forEach((section) => void island.mount(section));
    },
    (error: unknown) => console.error(error),
  );
}
