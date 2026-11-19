/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import { staticModel } from "@fxi/story";
import type { LoadedStory } from "../stories.ts";

/** Labels of the live story, read by the island from `data-labels`. */
const LABELS: Record<string, Record<string, unknown>> = {
  en: {
    loading: "Loading the map…",
    scroll: "Scroll",
    steps: {
      first: "First scene",
      previous: "Previous scene",
      next: "Next scene",
      last: "Last scene",
    },
    key: "Key",
    timeline: "Timeline",
    method: "Methodology & sources",
  },
  fr: {
    loading: "Chargement de la carte…",
    scroll: "Défiler",
    steps: {
      first: "Première scène",
      previous: "Scène précédente",
      next: "Scène suivante",
      last: "Dernière scène",
    },
    key: "Légende",
    timeline: "Chronologie",
    method: "Méthodologie et sources",
  },
};

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A story as plain HTML: the page without JS, without WebGL2, or with
 * reduced motion. The island (`/islands/boot.js`) replaces it with the live
 * story when it can, and puts it back if the first view fails.
 */
export function StoryEmbed({
  story,
  locale,
}: {
  story: LoadedStory;
  locale: string;
}) {
  const base = `/stories/${story.slug}/`;
  const model = staticModel(story.story, story.views, {
    locale,
    assetBase: base,
  });
  return (
    <section
      class="story"
      aria-label={model.title}
      data-island="story"
      data-src={base}
      data-locale={locale}
      data-labels={JSON.stringify(LABELS[locale] ?? LABELS.en)}
    >
      <div class="story-static">
        {model.scenes.map((scene) => (
          <section
            class={scene.prelude ? "story-scene is-prelude" : "story-scene"}
            id={scene.id}
          >
            {scene.number !== null && (
              <p class="story-kicker">
                <span class="story-number">{pad(scene.number)}</span>
                {scene.label}
              </p>
            )}
            {scene.prelude ? (
              <h1>{scene.heading ?? scene.name}</h1>
            ) : (
              <h2>{scene.heading ?? scene.name}</h2>
            )}
            {scene.runs.map((runs) => (
              <p>
                {runs.map((run) =>
                  run.href ? (
                    <a href={run.href} rel="noopener noreferrer">
                      {run.text}
                    </a>
                  ) : (
                    run.text
                  ),
                )}
              </p>
            ))}
            {scene.figures
              .filter((figure) => figure.src)
              .map((figure) => (
                <figure>
                  <img src={figure.src} alt={figure.alt} loading="lazy" />
                  {figure.caption && <figcaption>{figure.caption}</figcaption>}
                </figure>
              ))}
            {scene.widgets
              .filter((widget) => widget.caption)
              .map((widget) => (
                <p class="story-note">{widget.caption}</p>
              ))}
            {scene.notes.map((note) => (
              <p class="story-note">{note}</p>
            ))}
            {scene.references.length > 0 && (
              <p class="story-sources">
                {scene.references.map((reference, index) => (
                  <>
                    {index > 0 && " · "}
                    <a href={reference.url} rel="noopener noreferrer">
                      {reference.label}
                    </a>
                  </>
                ))}
              </p>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
