/** @jsxRuntime automatic */
/** @jsxImportSource preact */
import type { ComponentChildren } from "preact";
import type { PageContext } from "@fxi/gridstatic";

const NAV: Record<string, { href: string; label: string }[]> = {
  en: [
    { href: "/en/stories/", label: "Stories" },
    { href: "/en/news/", label: "News" },
    { href: "/en/about/", label: "About" },
  ],
  fr: [
    { href: "/fr/stories/", label: "Stories" },
    { href: "/fr/news/", label: "Actualités" },
    { href: "/fr/about/", label: "À propos" },
  ],
};

export function Layout(
  props: PageContext & {
    title: string;
    children: ComponentChildren;
    /** The page embeds a story: full width, and the island script. */
    story?: boolean;
  },
) {
  const { site, locale, alternates, title, children, story } = props;
  const siteTitle = site.title[locale] ?? site.title[site.defaultLocale];
  return (
    <html lang={locale}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${title} · ${siteTitle}`}</title>
        {Object.entries(alternates).map(([lang, href]) => (
          <link rel="alternate" hreflang={lang} href={href} />
        ))}
        <link rel="stylesheet" href="/site.css" />
        {story && <script type="module" src="/islands/boot.js" />}
      </head>
      <body>
        <header class="site-header">
          <a class="brand" href={`/${locale}/`}>
            {siteTitle}
          </a>
          <nav>
            {(NAV[locale] ?? []).map((item) => (
              <a href={item.href}>{item.label}</a>
            ))}
          </nav>
          <nav class="locales" aria-label="Language">
            {Object.entries(alternates).map(([lang, href]) => (
              <a href={href} hreflang={lang} lang={lang}>
                {lang.toUpperCase()}
              </a>
            ))}
          </nav>
        </header>
        <main class={story ? "has-story" : undefined}>{children}</main>
      </body>
    </html>
  );
}

export function formatDate(date: Date | undefined, locale: string): string {
  return date
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(date)
    : "";
}
