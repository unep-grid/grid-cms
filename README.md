# gridcms

A git-based CMS for static sites. Editors log in with GitLab, every save is a
commit, and the site builds from Markdown with TSX templates.

| Package                               | Role                                                        | Status     |
| ------------------------------------- | ----------------------------------------------------------- | ---------- |
| `packages/static` (`@fxi/gridstatic`) | Renderer shared by CI and the editor's live preview         | v0, tested |
| `packages/cms` (`@fxi/gridcms`)       | Editor app: React, shadcn/ui, Plate                         | planned    |
| `packages/server`                     | Thin stateless server: GitLab login, commit proxy, S3 media | planned    |
| `examples/site`                       | Example site, a stand-in for `unepgrid.static`              | fixture    |

```bash
npm install
npm test                 # vitest
npm run quality          # prettier, eslint, tsc
npm run build:example    # examples/site/dist
```

Requires Node 22+ and npm 11+.

## Sites

A site holds `gridcms.config.ts`, its `templates/*.tsx` and
`content/<collection>/<locale>/<slug>.md`:

```ts
const news = defineCollection({
  dir: "content/news",
  label: { en: "News", fr: "Actualités" },
  schema: baseSchema.extend({ summary: z.string().optional() }),
  route: "/{locale}/news/{slug}/",
  template: ArticlePage,
  index: { route: "/{locale}/news/", template: NewsIndex },
});
export default defineConfig({ locales: ["en", "fr"], defaultLocale: "en", collections: { news }, ... });
```

Build it with `gridstatic build [--root .] [--out dist] [--drafts]`. The command exits 1 when any
file has an issue.

## Rules

- **Frontmatter:** `title` and `status` (`draft` | `published`, default `draft`); `date` and
  `translationKey` are optional. Translations are linked by `translationKey`, otherwise by the
  same slug.
- **Drafts** are left out of the build. Only `--drafts`, meant for the preview, renders them.
- **Markdown** is GFM. Raw HTML is dropped and the output is sanitized, so content cannot inject
  scripts.
- **Browser safety:** `@fxi/gridstatic` (the `.` export) and site templates must also run in the
  browser. ESLint bans `fs`, `path` and `sharp` there; Node code lives in
  `@fxi/gridstatic/node`.
