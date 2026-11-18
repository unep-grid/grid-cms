/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import type { BaseData, EntryTemplate, ListTemplate } from "@fxi/gridstatic";
import { loadedStory } from "../stories.ts";
import { Layout, formatDate } from "./layout.tsx";
import { StoryEmbed } from "./story.tsx";

type NewsData = BaseData & {
  summary?: string;
  categories: string[];
  image?: string;
};

type StoryData = BaseData & {
  story?: string;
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

/**
 * A standard page, or a page showing a story (`story: <slug>`): the story,
 * then the Markdown body, if any.
 */
export const StaticPage: EntryTemplate<StoryData> = ({ entry, ...context }) => {
  const story = loadedStory(entry);
  return (
    <Layout {...context} title={entry.data.title} story={Boolean(story)}>
      {story ? (
        <StoryEmbed story={story} locale={entry.locale} />
      ) : (
        <h1>{entry.data.title}</h1>
      )}
      {entry.body.trim() && (
        <div class="prose" dangerouslySetInnerHTML={{ __html: entry.html }} />
      )}
    </Layout>
  );
};

/** The home page: a story, or standard content. Same rules as a page. */
export const HomePage = StaticPage;

/** A story of the Stories section. */
export const StoryPage = StaticPage;

const STORIES_TITLE: Record<string, string> = {
  en: "Stories",
  fr: "Stories",
};

export const StoriesIndex: ListTemplate<StoryData> = ({
  items,
  ...context
}) => (
  <Layout {...context} title={STORIES_TITLE[context.locale] ?? "Stories"}>
    <h1>{STORIES_TITLE[context.locale]}</h1>
    <ul class="cards">
      {items.map((item) => (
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
