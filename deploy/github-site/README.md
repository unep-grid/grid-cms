# Private GitHub website

This optional Kustomize overlay connects the CMS to
[unep-grid/grid-website](https://github.com/unep-grid/grid-website) on
`main`. The base manifests still use local Git on a PVC. Applying the
overlay changes the destination of **every save**, including drafts and
media metadata. Keep the website repository private.

## Before switching

1. Review the initial site commit and push it to the empty private
   repository. Check that the website build passes. The seed intentionally
   excludes the local demo's Git history and test uploads. If an existing
   pod has editorial changes, pause edits and reconcile them separately.
   Back up its PVC and retain the old image and secrets.
2. Keep the [login app](../README.md#github-app-for-staging) on Members
   read-only. For the worker, [register a separate private GitHub App](https://github.com/organizations/unep-grid/settings/apps/new?name=UNEP-GRID%20Website%20Writer&url=https%3A%2F%2Fcms.staging.unepgrid.ch&contents=write&public=false&webhook_active=false)
   with **Repository permissions → Contents → Read and write**. Disable
   webhooks. Install it only on `unep-grid/grid-website`. It needs no
   OAuth callback, client secret or workflow permission. Branch rules must
   permit direct commits by this app. Do not enable force pushes.
3. Generate a private key for the writer app. In the same namespace as the
   existing `gridcms` Secret, provision another Secret named `grid-website`
   with keys `GITHUB_SITE_CLIENT_ID` (writer Client ID) and `app.pem` (the
   original multiline PEM). Keep both in the team's secret manager. Mount
   the PEM as a file, never in the image or either Git repository.
4. Build a private image from reviewed revisions of both repositories.
   Replace the example tag with an immutable identifier for that pair.
   The Docker context named `website-design` supplies the configuration,
   templates, public assets and islands. The CMS lockfile supplies their
   dependencies. Use BuildKit with named context support.

```sh
docker build --build-context website-design=../grid-website -t gridcms:local .
npm run smoke
kubectl kustomize deploy/github-site
```

The smoke test uses the sample content and fake identities. Test the writer
in a disposable private repository before switching live editors. Never
publish the private design image as the public CMS image. The default
CMS workflow has no access to the private repository.

## Activation and rollback

Publish the tested image to the private registry when authorized. Replace
`replace-with-tested-tag` in this overlay with the tested image tag and
verify the cluster's pull permissions. Review the rendered diff and apply
`deploy/github-site` instead of `deploy/kubernetes`. Keep the same ingress,
TLS, login and S3 configuration. Do not prune the original PVC.

Check readiness, then save an agreed test draft. Verify the attributed
commit on GitHub, a conflict from a stale tab and draft exclusion on the
published site. Restart the pod and verify the saved draft is still there.
To roll back, pause writes, reconcile any new GitHub commits, and reapply
the previous base manifests and image with the original PVC.

## How publication works

- The worker [authenticates as the installation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)
  and requests a short-lived token limited to the website. The browser
  receives only its usual editor session.
- Each save checks per-file revisions, creates one Git tree and commit,
  then [fast-forwards the branch](https://docs.github.com/en/rest/git/refs#update-a-reference).
  If the branch moves, the worker rechecks the files and returns HTTP 409
  on a conflicting edit. Repository policy failures are never bypassed.
- Startup, CMS commits and external changes detected every 60 seconds
  trigger rendering from a single GitHub revision. Published output goes
  to an ephemeral volume. A failed refresh keeps the last successful site
  until the pod is replaced. A cold start needs GitHub access. The worker
  never falls back to a local content repository on GitHub errors.
- Runtime reads cover Markdown, settings, story JSON and the media manifest.
  Put images in S3. The worker runs only design code packaged in the image.
  Template, configuration, public asset and island changes require a new
  image. GitHub Actions on the website validates builds independently.
- This adapter suits a small site. File listings fetch content and latest
  commit per file, so monitor GitHub API limits as collections grow.
