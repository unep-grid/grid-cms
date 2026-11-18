# Agent instructions

gridcms is a git-based CMS: editors log in with GitLab, every save is a commit,
and sites build from Markdown with TSX templates. See README.md for the
packages and commands.

## Commits

- Single line, Conventional Commits, no co-author.

## Architecture rules

- Git is the only source of truth for content, and S3 is a blob store. The
  server holds no database, no queue and no copy of the content.
- `@fxi/gridstatic` (the `.` export) and site templates also run in the
  browser preview. Never import `fs`, `path` or `sharp` there; Node-only code
  goes in `packages/static/src/node.ts`. ESLint enforces this.
- Markdown is GFM with raw HTML dropped and the output sanitized. Content is
  never evaluated as code.
- The preview iframe is sandboxed without `allow-same-origin`.
- The browser never sees a GitLab token, only an httpOnly session cookie.
  Writes need the `X-GridCMS` header, and the server only accepts writes to
  `content/**` and `media.json`.
- Commits send the base commit per file. A file changed since the base is a
  conflict (409), never a silent overwrite.

## Dev and demo

- `npm run dev` starts the server on :8787 (tsx watch), the editor on :5280
  (Vite) and the built site on :8788. Port 5173 is left free for
  grid-homepage.
- Mock mode is the default. Content commits go to `.data/repo`, a real local
  git repo seeded from `examples/site`; `npm run demo:reset` wipes it.
  Media go to S3 when `S3_KEY` is set, otherwise to an in-memory store.
- S3 is Exoscale `ch-gva-2`, bucket `unepgrid-site`, prefix `demo/`. The key
  is limited to that bucket (checked 2026-11-17): other buckets and the
  account-wide bucket listing return 403.
- The Vite proxy uses `^/media/` (files), not `/media`, which is the editor's
  media page.
- Site templates are Preact and need the `@jsxRuntime automatic` and
  `@jsxImportSource preact` pragmas; the editor app is React.
- Test the UI in a real browser: Tiptap Markdown round trips and React effect
  loops do not show up in unit tests.

## Secrets

- `.env` holds real credentials and is gitignored. `.env.demo` lists the
  keys with placeholders. Never print, log or commit secret values.

## Checks

- Before handoff: `npm run quality`, `npm test`, `git diff --check`.
- Pin new dependencies to exact versions published at least two weeks ago.

## Stories

- The story format belongs to `@fxi/story` (`../story`), the globe adapter to
  `@fxi/projversor/story` (`../projversor`). Both come from npm. To try an
  unreleased change, link the sibling locally, but never commit a `file:`
  dependency: CI checks out this repository alone. Publishing and pushing
  those packages need the user's go-ahead.
- Site templates render `staticModel()` for the fallback; the island in
  `examples/site/islands/` mounts the live story. Rebuild islands after
  changing projversor: `npm run build:islands -w examples/site`.
- The server validates story JSON with `@fxi/story` and `STORY_LAYOUTS`
  (default: the projversor adapter's) before any commit.
- The editor writes `story.json` with `JSON.stringify(…, 2)`: keep example
  stories in that format (excluded from Prettier) so saves give small diffs.
