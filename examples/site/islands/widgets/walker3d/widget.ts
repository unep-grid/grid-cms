import type { LocalizedText } from "@fxi/story";
import "./walker3d.css";
import type { WalkerText } from "./labels";
import type { WidgetContext, WidgetInstance } from "../registry";
import { createWalker3D } from "./walker3d";

/**
 * The 3D Walker circulation as a widget: while on screen, it alternates by
 * itself, Normal then El Niño, each held a few seconds with an eased morph
 * between. The two words above the figure say which state shows; they are
 * not controls. It runs only while its scene is on.
 */

const HOLD_MS = 5000;
const MORPH_MS = 2000;

const WORDS = [
  "rising",
  "sinking",
  "trades",
  "warm",
  "thermocline",
  "maritime",
  "america",
  "west",
  "description",
  "unsupported",
] as const satisfies readonly (keyof WalkerText)[];

const SWATCHES = ["warm", "cool", "thermocline"] as const;
const SWATCH_COLORS: Record<(typeof SWATCHES)[number], string> = {
  warm: "#ff6a3d",
  cool: "#2fb8e6",
  thermocline: "#66f2ff",
};

export interface Walker3DConfig {
  /** The two states, Normal and El Niño, named over the figure. */
  states: [LocalizedText, LocalizedText];
  caption: LocalizedText;
  /** Labels of the colour key. */
  key: Record<(typeof SWATCHES)[number], LocalizedText>;
  /** Words drawn in the figure, its alternative text and its fallback. */
  words: Record<(typeof WORDS)[number], LocalizedText>;
  /** Particle count multiplier, 1 by default. */
  density?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is LocalizedText =>
  isRecord(value) &&
  Object.keys(value).length > 0 &&
  Object.values(value).every((v) => typeof v === "string");

/** Validate a walker3d config; throws on the first problem, with its path. */
export function parseWalker3DConfig(value: unknown): Walker3DConfig {
  const fail = (path: string, what: string): never => {
    throw new Error(`walker3d config: ${path} ${what}`);
  };
  if (!isRecord(value)) {
    return fail("", "must be an object");
  }
  if (
    !Array.isArray(value.states) ||
    value.states.length !== 2 ||
    !value.states.every(isText)
  ) {
    fail("states", "must be two localized texts");
  }
  if (!isText(value.caption)) {
    fail("caption", "must be a localized text");
  }
  for (const [group, keys] of [
    ["key", SWATCHES],
    ["words", WORDS],
  ] as const) {
    const record = value[group];
    if (!isRecord(record)) {
      return fail(group, "must be an object");
    }
    for (const key of keys) {
      if (!isText(record[key])) {
        fail(`${group}.${key}`, "must be a localized text");
      }
    }
  }
  if (
    value.density !== undefined &&
    !(typeof value.density === "number" && value.density > 0)
  ) {
    fail("density", "must be a positive number");
  }
  return value as unknown as Walker3DConfig;
}

export function walker3d(
  host: HTMLElement,
  context: WidgetContext,
): WidgetInstance {
  const { doc, t } = context;
  const win = doc.defaultView!;
  const config = parseWalker3DConfig(context.config);
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  host.classList.add("zs-walker3d");
  const figure = doc.createElement("figure");
  figure.className = "zs-walker3d-figure";

  // Which state shows: the underline follows the morph.
  const state = doc.createElement("p");
  state.className = "zs-walker3d-state";
  state.setAttribute("aria-hidden", "true");
  const words = config.states.map((text) => {
    const word = doc.createElement("span");
    word.textContent = t.text(text);
    state.append(word);
    return word;
  });

  const plot = doc.createElement("div");
  plot.className = "zs-walker3d-plot";
  const caption = doc.createElement("figcaption");
  caption.className = "zs-walker3d-caption";
  caption.textContent = t.text(config.caption);
  figure.append(state, plot, caption);
  host.append(figure);

  const text = {} as WalkerText;
  for (const word of WORDS) {
    text[word] = t.text(config.words[word]);
  }
  const walker = createWalker3D(plot, {
    text,
    reduced,
    density: config.density ?? 1,
    onMorph(t) {
      words[0].classList.toggle("is-current", t < 0.5);
      words[1].classList.toggle("is-current", t >= 0.5);
    },
  });
  walker.setMorph(0, 0);

  // Normal, El Niño, Normal…: each held, then morphed to the other. After
  // the first hold, each wait covers the morph before it too.
  let timer = 0;
  const cycle = (target: number, wait: number) => {
    timer = win.setTimeout(() => {
      walker.setMorph(target, MORPH_MS);
      cycle(1 - target, MORPH_MS + HOLD_MS);
    }, wait);
  };
  const stop = () => {
    win.clearTimeout(timer);
    walker.stop();
  };

  return {
    // The colour key goes to the legend band while the scene is on.
    legend: SWATCHES.map((swatch) => ({
      color: SWATCH_COLORS[swatch],
      label: t.text(config.key[swatch]),
      shape: swatch === "thermocline" ? "line" : "dot",
    })),
    enter() {
      stop();
      walker.setMorph(0, 0);
      walker.start();
      cycle(1, HOLD_MS);
    },
    leave: stop,
    destroy() {
      stop();
      walker.destroy();
    },
  };
}
