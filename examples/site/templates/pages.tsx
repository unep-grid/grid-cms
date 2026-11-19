/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import type {
  BaseData,
  Entry,
  EntryTemplate,
  ListTemplate,
} from "@fxi/gridstatic";
import { loadedStory } from "../stories.ts";
import { Layout, formatDate } from "./layout.tsx";
import { StoryEmbed } from "./story.tsx";

type NewsData = BaseData & {
  summary?: string;
  categories: string[];
  image?: string;
};

type StoryData = BaseData & {
  type: "page" | "story" | "embed" | "redirect";
  embed?: string;
  embedHeight?: number;
  summary?: string;
  image?: string;
};

export const ArticlePage: EntryTemplate<NewsData> = ({ entry, ...context }) => (
  <Layout {...context} title={entry.data.title}>
    <article class="article">
      <p class="kicker">{entry.data.categories.join(" · ")}</p>
      <h1>{entry.data.title}</h1>
      {entry.data.date && (
        <time dateTime={entry.data.date.toISOString()}>
          {formatDate(entry.data.date, entry.locale)}
        </time>
      )}
      {entry.data.image && <img src={entry.data.image} alt="" />}
      <div class="prose" dangerouslySetInnerHTML={{ __html: entry.html }} />
    </article>
  </Layout>
);

const NEWS_TITLE: Record<string, string> = { en: "News", fr: "Actualités" };

export const NewsIndex: ListTemplate<NewsData> = ({ items, ...context }) => (
  <Layout {...context} title={NEWS_TITLE[context.locale] ?? "News"}>
    <h1>{NEWS_TITLE[context.locale]}</h1>
    <ul class="cards">
      {items.map((item) => (
        <li>
          <a href={item.url}>{item.data.title}</a>
          {item.data.summary && <p>{item.data.summary}</p>}
        </li>
      ))}
    </ul>
  </Layout>
);

/** An app from an allowed host, sandboxed: it cannot reach our pages. */
function EmbedFrame({ entry }: { entry: Entry<StoryData> }) {
  return (
    <figure class="embed">
      <iframe
        src={entry.data.embed}
        title={entry.data.title}
        loading="lazy"
        referrerpolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
        allow="fullscreen"
        style={{ height: `${entry.data.embedHeight ?? 720}px` }}
      />
      <figcaption>
        <a href={entry.data.embed} rel="noopener noreferrer">
          {entry.data.title}
        </a>
      </figcaption>
    </figure>
  );
}

/**
 * Every page, by type: Markdown (`page`), a story (`story`) or an embedded
 * app (`embed`). Only a `page` shows its body. Redirects never get here:
 * the collection's `redirect` turns them into redirect pages.
 */
export const Page: EntryTemplate<StoryData> = ({ entry, ...context }) => {
  const { type } = entry.data;
  const story = type === "story" ? loadedStory(entry) : undefined;
  return (
    <Layout {...context} title={entry.data.title} story={Boolean(story)}>
      {story ? (
        <StoryEmbed story={story} locale={entry.locale} />
      ) : (
        <div class="page-head">
          <h1>{entry.data.title}</h1>
        </div>
      )}
      {type === "embed" && entry.data.embed && <EmbedFrame entry={entry} />}
      {type === "page" && entry.body.trim() && (
        <div class="prose" dangerouslySetInnerHTML={{ __html: entry.html }} />
      )}
    </Layout>
  );
};

const STORIES_TITLE: Record<string, string> = {
  en: "Stories",
  fr: "Stories",
};

/** `/{locale}/stories/`: the story pages, whatever their place in menus. */
export const StoriesIndex: ListTemplate<StoryData> = ({
  items,
  ...context
}) => (
  <Layout {...context} title={STORIES_TITLE[context.locale] ?? "Stories"}>
    <h1>{STORIES_TITLE[context.locale]}</h1>
    <ul class="cards">
      {items
        .filter((item) => item.data.type === "story")
        .map((item) => (
          <li>
            {item.data.image && (
              <img src={item.data.image} alt="" loading="lazy" />
            )}
            <a href={item.url}>{item.data.title}</a>
            {item.data.summary && <p>{item.data.summary}</p>}
          </li>
        ))}
    </ul>
  </Layout>
);
