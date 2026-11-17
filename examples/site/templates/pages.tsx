/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import type { BaseData, EntryTemplate, ListTemplate } from "@fxi/gridstatic";
import { Layout, formatDate } from "./layout.tsx";

type NewsData = BaseData & {
  summary?: string;
  categories: string[];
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

export const StaticPage: EntryTemplate = ({ entry, ...context }) => (
  <Layout {...context} title={entry.data.title}>
    <h1>{entry.data.title}</h1>
    <div class="prose" dangerouslySetInnerHTML={{ __html: entry.html }} />
  </Layout>
);
