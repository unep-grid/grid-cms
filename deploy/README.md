# GridCMS staging

The staging pod runs a Rust/Axum backend and a private Node worker. On
port 8080, Axum handles GitHub sign-in and forwards the CMS and API to the
worker over loopback. Node validates sessions and handles Git, the build
and S3. Port 8081 serves published content, the story preview shell and
uploaded media **without sign-in**. Keep both hosts on an internal ingress.

## GitHub App for staging

1. An organization owner can [open the prefilled registration form](https://github.com/organizations/unep-grid/settings/apps/new?name=UNEP-GRID%20CMS%20Staging&url=https%3A%2F%2Fcms.staging.unepgrid.ch&callback_urls%5B%5D=https%3A%2F%2Fcms.staging.unepgrid.ch%2Fauth%2Fcallback&members=read&public=false&webhook_active=false).
   Verify the owner is `unep-grid`, visibility is private, webhooks are off,
   and the only requested organization permission is **Members — Read-only**.
   No repository content permission is needed. Set the callback to
   `https://cms.staging.unepgrid.ch/auth/callback`. If the host changes,
   update the callback and `PUBLIC_URL` together.
2. Register and install the app on `unep-grid`. If GitHub asks for a
   repository selection, limit it to `grid-cms`. Generate a client secret.
   Store the **Client ID** and **Client secret** in the cluster secret manager
   as `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The app ID, private key
   and personal access tokens are not needed.
3. Manage editors in [cms-editors](https://github.com/orgs/unep-grid/teams/cms-editors).
   The Deployment sets `GRIDCMS_MODE=github`, `GITHUB_ORG=unep-grid` and
   `GITHUB_TEAM=cms-editors`. An active membership grants full editorial
   access, including publishing. GitHub repository write access alone
   does not qualify. All edits go to the local Git repository on the PVC.
4. After deployment, test sign-in with a member and a non-member. A missing
   team or inaccessible membership denies login. Check the app installation,
   accepted permissions and team slug if a member cannot sign in.

The [GitHub App web flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)
uses state and PKCE. Rust fetches the identity and checks
[team membership](https://docs.github.com/en/rest/teams/members#get-team-membership-for-a-user)
at login, then drops the GitHub token. The encrypted HttpOnly session
expires after one hour. Removed members may retain access until expiry.
Restarting the pod invalidates all sessions immediately. Have editors save
drafts first. Keep callback query strings out of ingress logs.

## Run locally

From the repository root, generate a private file once. The shell refuses
to overwrite an existing file.

```sh
(umask 077; set -C; printf 'STAGING_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env.staging)
docker compose --env-file .env.staging up --build
```

Open <http://localhost:8080> with username `gridcms` and the password in
`.env.staging`, then choose Alice or Léo. The published site is at
<http://localhost:8081>. Use the same host spelling for the preview.
Compose keeps the Git repository on the `demo` volume. Media are in memory
unless both S3 variables are configured. Keep the local S3 prefix separate
from the cluster if using the same bucket. Use `docker compose --env-file
.env.staging down` to stop without deleting the volume.

For local GitHub testing use a separate app with callback
`http://localhost:8080/auth/callback`, set `GRIDCMS_MODE=github` and both
GitHub client variables in `.env.staging`. Mock mode is the Compose default.
Only mock mode uses the shared password. The image requires an explicit
mode and exits on missing credentials.

## Verify a candidate

```sh
npm ci
npm run quality
npm test
cargo test --locked --manifest-path server/Cargo.toml
npx playwright install chromium
docker build -t gridcms:local .
npm run smoke
kubectl kustomize deploy/kubernetes
```

Stop Compose first. The smoke test runs disposable containers for both modes
on loopback ports 8080 and 8081. It checks the GitHub redirect and rejected
state without contacting GitHub. Rust tests use a loopback provider and
the real Node session decoder. A live GitHub login still requires the app.

## Deploy to Kubernetes

1. Push the reviewed changes to `main` on [unep-grid/grid-cms](https://github.com/unep-grid/grid-cms).
   GitHub Actions tests the Linux amd64 image and publishes the same image to
   `ghcr.io/unep-grid/grid-cms` with the full commit SHA and `staging` tags.
   PRs run checks only. Allow package writes for the workflow and grant the
   cluster pull access, e.g. via an image pull secret on its service account
   if the package is private. No cluster credentials go into GitHub Actions.
2. Review [staging.yaml](kubernetes/staging.yaml). Set the internal ingress
   class used by the cluster, DNS and the TLS secret `gridcms-tls` for
   `cms.staging.unepgrid.ch` and `site.staging.unepgrid.ch`. Keep both origins
   distinct, HTTPS, without trailing slashes. Update the ingress and URL
   variables together. Configure the controller to accept 64 MiB requests
   and a 130 s timeout. The annotations shown are specific to NGINX.
3. Provide a default storage class supporting ReadWriteOnce and fsGroup 1000.
   The single replica uses Recreate to avoid two Git writers. Budget a short
   interruption during upgrades. Back up the PVC before replacing it.
4. Provision a Secret named `gridcms` with the four keys in
   [secret.env.example](secret.env.example). Use the GitHub App credentials
   and a scoped S3 key pair. For manual creation keep a private file outside
   the checkout. Never use the local development or Compose environment file.
5. Select the intended cluster and namespace. Prefer the immutable commit
   tag in `kustomization.yaml` instead of the rolling `staging` tag. Example
   for an existing namespace and first-time Secret creation follows.

```sh
kubectl config current-context
namespace=gridcms-staging
kubectl -n "$namespace" create secret generic gridcms --from-env-file="$HOME/.config/gridcms/staging.env"
kubectl -n "$namespace" apply -k deploy/kubernetes
kubectl -n "$namespace" rollout status deployment/gridcms
curl -fsS https://cms.staging.unepgrid.ch/readyz
```

When reusing the rolling tag or rotating a Secret, restart the Deployment
to pick up changes. Check the new version with two browsers, publish a test
entry, verify its site URL, upload an image and check persistence after a
restart. Roll back by applying the previous SHA. Image rollback leaves Git
and the media objects untouched.

## Alternative content repository

To store edits in the private GitHub site repository and remove the PVC dependency, use the [website overlay](github-site/README.md). The following persistence instructions apply to the base deployment only.

## Persistence and reset

- The first start seeds `/app/.data/repo` from `examples/site`. The PVC holds
  this local Git repository and the generated site.
  Later starts reuse the repository, including the seeded templates and
  public files. An image upgrade updates the editor and island bundles.
  For template or CSS updates, migrate the tracked files in the demo repo
  or seed a fresh volume after backup.
- The staging manifests require S3 credentials. The configured endpoint is
  Exoscale Geneva `ch-gva-2`, bucket `unepgrid-site`, prefix
  `gridcms-staging/`. Never point staging at `demo/`. A prefix separates
  object names, but access depends on the key's permissions. Prefer a
  dedicated scoped credential. A dedicated private bucket can be substituted
  via `S3_BUCKET`. The worker needs object reads and writes, no bucket creation.
- For a fresh demo, scale to zero, snapshot the PVC, change the claim name in
  both resources and select a fresh S3 prefix. Reapply with one replica.
  Keep the previous claim and prefix for recovery. The local `demo:reset`
  script is unrelated to Kubernetes.
