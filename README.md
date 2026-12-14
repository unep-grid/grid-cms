# gridcms

A Git-based CMS for static sites. Every save is a commit, and sites build
from Markdown with TSX templates. Staging uses GitHub sign-in. Local development uses mock identities.
[unep-grid/grid-cms](https://github.com/unep-grid/grid-cms) hosts the source.
Membership in `unep-grid/cms-editors` grants editorial access on staging.

## How the two repositories work together

![The website CI combines a pinned grid-cms revision and the grid-website design. DevOps deploys the image to Kubernetes. Each save commits to grid-website and the worker renders published pages. Media files live in S3.](docs/architecture.svg)

With the [GitHub website overlay](deploy/github-site/README.md), the private
[grid-website repository](https://github.com/unep-grid/grid-website) owns
the design and editorial content. Its CI builds a new image when the design
or pinned CMS version changes. The running worker reads content directly
from GitHub and rebuilds the site after each save. Drafts stay in Git.

## Packages

| Package                                   | Role                                                        |
| ----------------------------------------- | ----------------------------------------------------------- |
| `server/`                                 | Rust/Axum staging backend, access control and site delivery |
| `packages/static` (`@fxi/gridstatic`)     | Renderer shared by CI and the editor's live preview         |
| `packages/server` (`@fxi/gridcms-server`) | Thin stateless server: GitLab login, commit proxy, S3 media |
| `packages/cms` (`@fxi/gridcms`)           | Editor app: React, shadcn-style UI, Tiptap Markdown editor  |
| `examples/site`                           | Sample design and seed content for the local demo           |

## Team demo on Kubernetes

See the [staging guide](deploy/README.md) for Docker Compose, Kubernetes,
Exoscale S3, the Playwright smoke test and rollback. The proposed editor and
site hosts are `cms.staging.unepgrid.ch` and `site.staging.unepgrid.ch`.
The base manifests use one pod with a private Node worker and a persistent
local Git repository. The optional GitHub overlay shown above uses an
ephemeral build directory. See [GitHub App setup](deploy/README.md#github-app-for-staging)
before deployment. The shared password applies only to local mock containers.

## Local development

```bash
npm install
npm run build:islands -w examples/site
# Optional: copy .env.demo to .env and supply S3 credentials
npm run dev
```

| URL                   | What                                                    |
| --------------------- | ------------------------------------------------------- |
| http://localhost:5280 | Editor (Vite, hot reload)                               |
| http://localhost:8787 | Server API (tsx watch)                                  |
| http://localhost:8788 | Built site, rebuilt after each commit (stand-in for CI) |

The demo runs in **mock mode**:

- **Sign-in:** a fake GitLab page offers test accounts. Alice and Léo can
  edit; Eve is outside the editors group and is refused.
- **Content:** commits go to a real local git repo at `.data/repo`, seeded
  from `examples/site`. Inspect it with
  `git -C .data/repo log --format='%an | %s'`.
- **Media:** without S3 keys, files stay in memory. Otherwise they go to `S3_PREFIX` (default `demo/`).

`npm run demo:reset` deletes `.data` to start over.

Try the full flow:

1. Sign in as Alice.
2. Create a news entry and add its French translation, watching the live
   preview.
3. Upload a large photo on the Media page. It is shrunk in the browser, then
   converted to WebP with responsive sizes on the server.
4. Insert the photo into the article, then publish. The badge goes from
   Publishing to Live, and the page appears on :8788.
5. Edit a file behind the editor's back (`git -C .data/repo commit …`), then
   save in the editor: you get a conflict dialog, not an overwrite.

## Commands

```bash
npm test                 # vitest: renderer, server, markdown
npm run quality          # prettier, eslint, tsc (server/static + cms)
npm run build            # editor production bundle (packages/cms/dist)
npm run build:example    # examples/site/dist with the gridstatic CLI
```

Requires Node 22+ and npm 11+.

## Sites

A site holds `gridcms.config.ts`, its `templates/*.tsx` (Preact, with a
`@jsxImportSource preact` pragma) and `content/<collection>/<locale>/<slug>.md`:

```ts
const news = defineCollection({
  dir: "content/news",
  label: { en: "News", fr: "Actualités" },
  schema: baseSchema.extend({
    summary: z.string().max(300).optional(),
    image: z.string().optional().meta({ widget: "image" }),
  }),
  route: "/{locale}/news/{slug}/",
  template: ArticlePage,
  index: { route: "/{locale}/news/", template: NewsIndex },
});
```

- **Forms:** the editor builds its forms from the zod schemas.
- **Preview:** the editor bundles the site's own templates, so the preview
  matches the build exactly. Point `GRIDCMS_SITE` at another site folder to
  edit that site instead.
- **Build:** `gridstatic build [--root .] [--out dist] [--drafts]`. It exits
  with code 1 when any file has an issue.

## Rules

- **Frontmatter:** `title` and `status` (`draft` | `published`) are required.
  `date` and `translationKey` (which links translations) are optional.
- **Drafts** never reach the built site.
- **Markdown** is GFM. Raw HTML is dropped and the output is sanitized.
- **Clean saves:** saving keeps unchanged frontmatter byte for byte and
  normalizes soft wraps, so diffs stay small.
- **Server writes:** content, validated story paths and the media manifest can be written, and
  only with a session cookie plus the `X-GridCMS` header. A file changed since
  you opened it returns 409.
- **GitLab mode** (`GRIDCMS_MODE=gitlab`) uses a confidential OAuth app and a
  project access token. See `.env.demo`. It has not yet been tested against a
  real instance.

## Pages, home page and stories

- **One Pages collection.** Every page lives at `/{locale}/{slug}/`, with a
  `type`:
  - `page`: Markdown.
  - `story`: a projversor story (`story: <slug>`), then the Markdown body.
  - `embed`: an app in a sandboxed iframe. Its host must be listed in the
    site's `embeds.ts`; anything else fails the build.

  `/{locale}/stories/` lists the story pages. The editor's Pages list shows
  a Type column.

- **Home page.** The Home column of the Pages list is an exclusive radio,
  stored in one file, `content/site.json` (`{ "home": "<page>" }`). The page
  renders at `/{locale}/`, and its own URL redirects there (and stays out
  of the sitemap). Changing the home page is a one-line commit.
- **Story files.** `stories/<slug>/story.json` and `views.json` (format of
  [`@fxi/story`](../story)), plus `stories/<slug>/data/*.json` for widgets.
  Turning a page into a story uses its own slug for the folder by default.
- **Prelude.** A scene with `role: "prelude"` opens the story, unnumbered.
- **Rendering.** Every page is complete static HTML (`staticModel`):
  headings, text, sources and fallback images (`poster`, `alt`, `caption`
  on view blocks). The island `/islands/boot.js` (0.7 KB) loads the live
  story only with JS, WebGL2, no reduced motion and no `?fallback`. The
  static text comes back if the first view fails.
- **Editor.** A story page opens with two tabs, Page and Story. The Story
  tab (also at `/stories/<slug>`) has scenes with EN/FR side by side,
  prelude role, layout, theme, view and fallback image; views and data as
  validated JSON; quality checks; a live preview served by the site
  (`/__preview/story.html`, another origin than the editor), fed with the
  draft through `postMessage`.

The example site builds its islands with `npm run build:islands -w
examples/site` (`dist-islands/`); `npm run dev` serves them in the demo.
