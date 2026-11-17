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

## Secrets

- `.env` holds real credentials and is gitignored. `.env.demo` lists the
  keys with placeholders. Never print, log or commit secret values.

## Checks

- Before handoff: `npm run quality`, `npm test`, `git diff --check`.
- Pin new dependencies to exact versions published at least two weeks ago.
