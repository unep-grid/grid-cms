# GridCMS staging

The staging image runs one Rust/Axum backend and one private Node worker in
the same container. Axum checks HTTP Basic credentials on port 8080, forwards
the editor and API to the worker on loopback, and serves the built site and
media on port 8081. Node handles mock identities, session cookies, Git commits,
story validation, image processing, S3 and the TypeScript build.

The CMS password protects **all editor routes** except the two probes.
The site port serves published content, the story preview shell and uploaded
media **without a password**. Use internal DNS and an internal ingress for
both hosts. Anyone with the CMS password can pick either mock editor and
publish. Use sample data only. GitHub team permissions are future work.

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

Stop Compose first. The smoke test runs a fresh container on loopback ports
8080 and 8081 with a temporary Git repository and in-memory media, then stops
it. No S3 credentials are passed.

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
4. Provision a Secret named `gridcms` in the target namespace with the three
   keys in [.env.staging.example](../.env.staging.example). Generate a random
   shared password of at least 20 characters. Supply a scoped S3 key and secret
   through the team's secret manager. For manual creation, use a private
   file containing only these three variables. Never use the development
   `.env` as a Kubernetes secret.
5. Select the intended cluster and namespace. Prefer the immutable commit
   tag in `kustomization.yaml` instead of the rolling `staging` tag. Example
   for an existing namespace and first-time Secret creation follows.

```sh
kubectl config current-context
namespace=gridcms-staging
kubectl -n "$namespace" create secret generic gridcms --from-env-file=.env.staging
kubectl -n "$namespace" apply -k deploy/kubernetes
kubectl -n "$namespace" rollout status deployment/gridcms
curl -fsS https://cms.staging.unepgrid.ch/readyz
```

When reusing the rolling tag or rotating a Secret, restart the Deployment
to pick up changes. Check the new version with two browsers, publish a test
entry, verify its site URL, upload an image and check persistence after a
restart. Roll back by applying the previous SHA. Image rollback leaves Git
and the media objects untouched.

## Persistence and reset

- The first start seeds `/app/.data/repo` from `examples/site`. The PVC holds
  this local Git repository, the generated site and the demo session key.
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
