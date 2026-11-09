# Rebuild the solution without HMLAB

Scope clarified by the user on 2026-11-09: preserve the SOLUTION only. Do not
archive/migrate existing Odoo databases, attachments, sessions or their backups.
Nothing in this work deletes current HMLAB data. A future rebuild starts empty.
DigitalOcean Spaces is an option for backups of NEW cloud projects, not an
instruction to copy current HMLAB data into it.

## Required independent assets

1. This GitHub repository (or a verified Git source archive), with the frozen portal,
   tests, recipes, examples and version/provenance records.
2. The four selected Odoo image binaries in an independent private registry or
   verified offline archives. Digest references alone cannot recreate lost layers.
3. Access to supported public dependencies (or separately mirrored charts/images),
   and an actual validated version lock for the new cluster. Pinning/target
   acceptance remains pending; this is not an air-gapped release.
4. New infrastructure/domain/account access and fresh per-installation GitHub App,
   signing/bootstrap/pull/backup credentials through a trusted flow. Existing lab
   session/connect keys and Kubernetes admin.conf are not recovery prerequisites.

No old lab service should be an operational dependency: neither its registry nor
RustFS nor its API/SSH hosts must be needed once the solution assets are copied.
The original registry host in the image lock is provenance only. Cloud target
references point at the independent destination, and the offline audit performs
no network calls. The current registry still remains the only verified image
location until an independent copy has actually been verified.

## Tools

```sh
python scripts/solution.py template
python scripts/solution.py package-source --output recovery/solution-source.tar
python scripts/solution.py audit --manifest recovery/solution-assets.json
```

Packaging requires a clean, reviewed commit and archives ONLY committed source.
It reports Git revision and SHA256; no kubeconfig, secret export or database dump
is performed. Keep archives outside Git. package-source must be rerun after a new
release if an offline source copy is required.

The template defines only source + four OCI image archives, with unset checksums.
Place it as recovery/solution-assets.json (paths are relative to that directory),
copy actual artifacts and record independently reviewed SHA256/source revisions.
The audit streams archive checksums and verifies OCI tag, source-manifest identity,
metadata, configuration and every layer digest/size without extracting files.
It rejects escaping paths/symlinks and excludes existing Odoo data by contract.
A missing, unsealed, corrupt, converted or wrong-tag artifact is not marked safe.
The audit does not prove a cluster installation or destination import works;
deploymentVerified remains false until separate acceptance tests pass.

## VPN versus home LAN

Now: source/configuration/scripts/tests and small metadata only. No image layers
or current data have been copied. Source archives are small; image archives can
be large. Their real sizes are not yet measured. On the home LAN or a trusted
transfer server, perform image copies/exports, digest/checksum checks and an
isolated import/pull test. See IMAGES.md for auth and manifest-format details.
Do not send image layers through the laptop VPN unnecessarily.

If HMLAB is lost BEFORE images are preserved, the digest inventory cannot restore
them. Reacquire the authorized Enterprise/theme sources or an independently saved
image, rebuild if necessary, record new digests and test them. No recovery claim
can be made until the independent artifacts exist. Existing customer databases
are intentionally not restored in this scope.
