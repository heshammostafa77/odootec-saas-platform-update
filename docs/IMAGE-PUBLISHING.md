# Image publishing

`.github/workflows/publish-images.yml` builds the HMLAB runtime images from `main` and pushes
them to `registry.dev.odootec.com`:

| Image | Source |
| --- | --- |
| `odootec-store` | `apps/store` |
| `hmlab-sftp-import` | `apps/sftp-gateway` |
| `portal-catalog` | `images/portal-catalog` |

- Runs on every push to `main` that touches one of those folders, or by hand (**Actions → Publish
  images → Run workflow**). It never deploys.
- Each image is built for `linux/amd64`, must pass a Trivy gate with **no fixable HIGH or CRITICAL**
  finding, and is pushed as `<image>:<commit sha>`. The run summary lists each digest.
- The registry login is `hmlab-ci` (read and push), stored in the GitHub environment
  `registry-publish`, which only `main` can use. Its password is the `REGISTRY_PASSWORD` secret
  there and an entry in both files of `hmlab-platform/hmlab-registry-auth`. To revoke it, remove
  the `hmlab-ci:` lines from both files.

## Rolling out a published image

Take the digest from the run summary and pin it, for example:

```bash
helm upgrade odootec-store apps/store/chart -n odootec-store --reset-then-reuse-values \
  --set image=registry.dev.odootec.com/odootec-store@sha256:<digest>
```

The portal uses `catalog.image`, the SFTP gateway `image` (with `imagePullSecrets` set to
`hmlab-registry-pull`). Hand-built layers on the server are no longer needed.
