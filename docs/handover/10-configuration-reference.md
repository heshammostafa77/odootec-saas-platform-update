# 10 Configuration reference

[Index](00-index.md) · [Security and Secret names](07-security-and-access.md#secret-inventory)

## Sources and precedence

| Layer | How it is consumed |
| --- | --- |
| HMLAB chart | **[code]** The portal chart renders `defaults.json` and `github.json` and mounts its runtime ConfigMap; the backend reads both at startup. The root lab values and capacity/GitHub/catalog/platform-module overlays supply HMLAB settings. Evidence — `c59af69:chart/values.yaml`, `chart/templates/setup.yaml`, `chart/app/server.mjs`, `scripts/check.sh`, and the overlay files inventoried below. |
| Dependencies and credentials | **[code]** Selected integrations are wired with env values, `secretKeyRef` or Secret volumes. The catalog uses PostgreSQL role credentials, the Store uses its own database connection, and the SFTP process mounts an SSH host key and TLS cert/key files. Evidence — `c59af69:chart/templates/setup.yaml`, `chart/app/project-catalog.mjs`, `sftp-gateway/main.mjs`, `sftp-gateway/chart/templates/gateway.yaml`; `3579f14:store/chart/templates/store.yaml`, `store/server/db.mjs`. |
| Direct SaaS settings | **[code]** SaaS sizing and supported package mappings can be saved through application routes. Values from those records can differ from checked-in fallback values. **[cluster]** The installed sizing file matches `c59af69` and current CNPG workload CPU limits match the newer operator settings recorded in Git. Evidence — `c59af69:chart/app/saas-sizing.mjs`, `chart/app/saas-packages.mjs`, `chart/app/managed-saas.mjs`, [observed drift](03-infrastructure-inventory.md#drift). |
| Installer | **[code]** The installer uses explicit JSON inputs for provider, platform configuration and policies. Runtime overlays have their own env readers. The installer snapshot does not track the live HMLAB values automatically. Evidence — installer `767d0c0:README.md`, `scripts/platform.py`, `scripts/infrastructure.py`, `docs/CHECKPOINT.md`. |

## Environment variables

**[code]** Alphabetical identifier inventory from `git cat-file --batch` at portal `c59af69`, Store `3579f14`, installer `767d0c0`. Evidence is the exact matching source line in each file. Rows may refer to declarations, readers, or shell/setup dependencies. Values are omitted.

| Name | Declaration or consumer |
| --- | --- |
| **[code]** `ACCESS_KEY_ID` | `767d0c0:workers/build_snapshot.py:289`, `767d0c0:workers/build_snapshot.py:291`, `c59af69:chart/app/backup-worker.py:67`, `c59af69:chart/app/import-worker.py:61` |
| **[code]** `ACCESS_SECRET_KEY` | `767d0c0:workers/build_snapshot.py:289`, `767d0c0:workers/build_snapshot.py:291`, `c59af69:chart/app/backup-worker.py:67`, `c59af69:chart/app/import-worker.py:61` |
| **[code]** `BACKUP_ACCESS_KEY_ID` | `767d0c0:runtime/cloud-live-server.mjs:19`, `c59af69:chart/app/backup-s3.mjs:23`, `c59af69:chart/templates/setup.yaml:327` |
| **[code]** `BACKUP_ACCESS_SECRET_KEY` | `767d0c0:runtime/cloud-live-server.mjs:19`, `c59af69:chart/app/backup-s3.mjs:23`, `c59af69:chart/templates/setup.yaml:332` |
| **[code]** `BACKUP_BRANCH` | `c59af69:chart/app/backup-worker.py:91` |
| **[code]** `BACKUP_BUCKET` | `767d0c0:workers/manual_archive.py:21`, `c59af69:chart/app/backup-worker.py:65`, `c59af69:chart/app/import-worker.py:196`, `c59af69:chart/app/import-worker.py:67`, `c59af69:chart/app/import-worker.py:81` |
| **[code]** `BACKUP_COMMENT` | `c59af69:chart/app/backup-worker.py:94` |
| **[code]** `BACKUP_DATABASE_UID` | `c59af69:chart/app/backup-worker.py:97` |
| **[code]** `BACKUP_ENDPOINT` | `767d0c0:workers/manual_archive.py:20`, `c59af69:chart/app/backup-worker.py:66`, `c59af69:chart/app/import-worker.py:61` |
| **[code]** `BACKUP_JOB_NAME` | `c59af69:chart/app/backup-worker.py:59` |
| **[code]** `BACKUP_LOCK_ENABLED` | `c59af69:chart/app/build-runner.py:304` |
| **[code]** `BACKUP_PREFIX` | `c59af69:chart/app/backup-worker.py:64` |
| **[code]** `BACKUP_PROJECT` | `c59af69:chart/app/backup-worker.py:59` |
| **[code]** `BACKUP_REGION` | `767d0c0:workers/manual_archive.py:22`, `c59af69:chart/app/backup-worker.py:66`, `c59af69:chart/app/import-worker.py:61` |
| **[code]** `BACKUP_RETENTION_DAYS` | `c59af69:chart/app/backup-worker.py:60` |
| **[code]** `BACKUP_REVISION` | `c59af69:chart/app/backup-worker.py:92` |
| **[code]** `BACKUP_TYPE` | `c59af69:chart/app/backup-worker.py:93` |
| **[code]** `BIND` | `3579f14:store/server/index.mjs:7`, `c59af69:ui-preview/server.mjs:30` |
| **[code]** `BUILD_ADDONS_PATH` | `c59af69:chart/app/build-runner.py:217` |
| **[code]** `BUILD_DEVELOPMENT` | `c59af69:chart/app/build-runner.py:212`, `c59af69:chart/app/build-runner.py:226` |
| **[code]** `BUILD_REVISION` | `c59af69:chart/app/build-runner.py:288`, `c59af69:chart/app/build-runner.py:289` |
| **[code]** `BUILD_WEB_MODULE` | `c59af69:chart/app/build-runner.py:240`, `c59af69:chart/app/import-worker.py:178` |
| **[code]** `CLOUD_BACKUP_CA_REF` | `767d0c0:workers/manual_archive.py:19` |
| **[code]** `CLOUD_BACKUP_CA_SHA256` | `767d0c0:workers/manual_archive.py:17` |
| **[code]** `CLOUD_BACKUP_PREFIX` | `767d0c0:workers/manual_archive.py:22` |
| **[code]** `CLOUD_MANUAL_CONTEXT` | `767d0c0:workers/manual_archive.py:26` |
| **[code]** `CLOUD_PRIMARY` | `767d0c0:workers/primary_guard.py:20`, `767d0c0:workers/primary_guard.py:38` |
| **[code]** `CONTRACT_OPERATOR_IMAGE` | `767d0c0:scripts/operator_contracts.py:96` |
| **[code]** `CONTRACT_PLUGIN_IMAGE` | `767d0c0:scripts/operator_contracts.py:96` |
| **[code]** `DATABASE_URL` | `3579f14:store/server/db.mjs:5`, `3579f14:store/server/db.mjs:7` |
| **[code]** `DEV` | `c59af69:ui-preview/src/BackupDialog.tsx:11`, `c59af69:ui-preview/src/BranchActions.tsx:11`, `c59af69:ui-preview/src/Builds.tsx:12`, `c59af69:ui-preview/src/Collaborators.tsx:10`, `c59af69:ui-preview/src/Collaborators.tsx:6`, `c59af69:ui-preview/src/Collaborators.tsx:8`, `c59af69:ui-preview/src/CreateProject.tsx:17`, `c59af69:ui-preview/src/CreateProject.tsx:34`, `c59af69:ui-preview/src/Settings.tsx:10`, `c59af69:ui-preview/src/Shell.tsx:6`, `c59af69:ui-preview/src/main.tsx:39`, `c59af69:ui-preview/src/useRemote.ts:14` |
| **[code]** `DEVELOPMENT_MODULE_POLICY` | `c59af69:chart/app/build-runner.py:227` |
| **[code]** `DEVELOPMENT_MODULES` | `c59af69:chart/app/build-runner.py:228` |
| **[code]** `DIGITALOCEAN_TOKEN` | `767d0c0:scripts/live_terraform.py:12` |
| **[code]** `FRESH_DATABASE` | `c59af69:chart/app/build-runner.py:210` |
| **[code]** `GATEWAY_TOKEN` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:59`, `c59af69:sftp-gateway/main.mjs:7` |
| **[code]** `GITHUB_APP_ID` | `767d0c0:runtime/cloud-live-server.mjs:22`, `c59af69:chart/app/server.mjs:129` |
| **[code]** `GITHUB_CLIENT_ID` | `767d0c0:runtime/cloud-live-server.mjs:22`, `c59af69:chart/app/server.mjs:127` |
| **[code]** `GITHUB_CLIENT_SECRET` | `767d0c0:runtime/cloud-live-server.mjs:22`, `c59af69:chart/app/server.mjs:128` |
| **[code]** `GITHUB_LOGIN_CLIENT_ID` | `c59af69:chart/app/server.mjs:127` |
| **[code]** `GITHUB_LOGIN_CLIENT_SECRET` | `c59af69:chart/app/server.mjs:128` |
| **[code]** `GITHUB_PRIVATE_KEY` | `767d0c0:runtime/cloud-live-server.mjs:22`, `c59af69:chart/app/server.mjs:130` |
| **[code]** `GITHUB_WEBHOOK_SECRET` | `767d0c0:runtime/cloud-live-server.mjs:22`, `c59af69:chart/app/server.mjs:131` |
| **[code]** `HMLAB` | `c59af69:infra/hmlab/register-github-app.mjs:11` |
| **[code]** `HMLAB_CONNECT_HOST` | `c59af69:chart/app/build-runner.py:285`, `c59af69:chart/app/build-runner.py:286`, `c59af69:chart/app/project-workload.mjs:183`, `c59af69:chart/modules/hmlab_shared_state/connect_users.py:28`, `c59af69:chart/modules/hmlab_shared_state_legacy/connect_users.py:28`, `c59af69:chart/modules/hmlab_shared_state_legacy_v1/connect.py:36`, `c59af69:chart/modules/hmlab_shared_state_v1/connect.py:36` |
| **[code]** `HMLAB_CONNECT_KEY` | `c59af69:chart/modules/hmlab_shared_state/connect.py:10`, `c59af69:chart/modules/hmlab_shared_state/connect_users.py:27`, `c59af69:chart/modules/hmlab_shared_state_legacy/connect.py:10`, `c59af69:chart/modules/hmlab_shared_state_legacy/connect_users.py:27`, `c59af69:chart/modules/hmlab_shared_state_legacy_v1/connect.py:17`, `c59af69:chart/modules/hmlab_shared_state_v1/connect.py:17`, `c59af69:infra/hmlab/odoo-addon-test.yaml:61`, `c59af69:infra/hmlab/odoo-pilot.yaml:112` |
| **[code]** `HMLAB_CONNECT_ORIGIN` | `c59af69:chart/modules/hmlab_shared_state/connect.py:10`, `c59af69:chart/modules/hmlab_shared_state/connect.py:11`, `c59af69:chart/modules/hmlab_shared_state/connect_users.py:20`, `c59af69:chart/modules/hmlab_shared_state/connect_users.py:21`, `c59af69:chart/modules/hmlab_shared_state_legacy/connect.py:10`, `c59af69:chart/modules/hmlab_shared_state_legacy/connect.py:11`, `c59af69:chart/modules/hmlab_shared_state_legacy/connect_users.py:20`, `c59af69:chart/modules/hmlab_shared_state_legacy/connect_users.py:21`, `c59af69:chart/modules/hmlab_shared_state_legacy_v1/connect.py:18`, `c59af69:chart/modules/hmlab_shared_state_v1/connect.py:18` |
| **[code]** `HMLAB_CONNECT_PASSWORD` | `c59af69:chart/app/build-runner.py:280`, `c59af69:chart/app/build-runner.py:283`, `c59af69:chart/app/import-worker.py:236`, `c59af69:chart/app/project-workload.mjs:174`, `c59af69:chart/modules/hmlab_shared_state_legacy_v1/connect.py:53`, `c59af69:chart/modules/hmlab_shared_state_v1/connect.py:53`, `c59af69:infra/hmlab/odoo-addon-test.yaml:64`, `c59af69:infra/hmlab/odoo-pilot.yaml:115` |
| **[code]** `HMLAB_CONNECT_USER` | `c59af69:chart/modules/hmlab_shared_state_legacy_v1/connect.py:37`, `c59af69:chart/modules/hmlab_shared_state_v1/connect.py:37` |
| **[code]** `HMLAB_ENVIRONMENT` | `c59af69:chart/app/build-runner.py:282`, `c59af69:chart/app/project-workload.mjs:181` |
| **[code]** `HMLAB_MANAGED_API_TOKEN` | `3579f14:store/server/hmlab.mjs:23` |
| **[code]** `HMLAB_MANAGED_API_URL` | `3579f14:store/server/hmlab.mjs:23` |
| **[code]** `HMLAB_NEUTRALIZE_DATABASE` | `c59af69:chart/app/build-runner.py:218` |
| **[code]** `HMLAB_PACKAGE_API_URL` | `3579f14:store/server/hmlab.mjs:25` |
| **[code]** `HMLAB_PACKAGE_READER_TOKEN` | `3579f14:store/server/hmlab.mjs:25` |
| **[code]** `HMLAB_SESSION_DSN` | `c59af69:chart/app/build-runner.py:100`, `c59af69:chart/app/build-runner.py:162`, `c59af69:chart/app/build-runner.py:178`, `c59af69:chart/app/build-runner.py:307`, `c59af69:chart/app/import-worker.py:181`, `c59af69:chart/modules/hmlab_shared_state/session_store.py:120`, `c59af69:chart/modules/hmlab_shared_state/session_store.py:16`, `c59af69:chart/modules/hmlab_shared_state_legacy/session_store.py:13`, `c59af69:chart/modules/hmlab_shared_state_legacy/session_store.py:62`, `c59af69:chart/modules/hmlab_shared_state_legacy_v1/session_store.py:13`, `c59af69:chart/modules/hmlab_shared_state_legacy_v1/session_store.py:62`, `c59af69:chart/modules/hmlab_shared_state_v1/session_store.py:120`, `c59af69:chart/modules/hmlab_shared_state_v1/session_store.py:16`, `c59af69:infra/hmlab/odoo-addon-test.yaml:67`, `c59af69:infra/hmlab/odoo-pilot.yaml:107`, `c59af69:infra/hmlab/odoo-shared-state-test.yaml:22`, `c59af69:infra/hmlab/odoo-shared-state-test.yaml:62`, `c59af69:infra/hmlab/odoov20-restore-odoo.yaml:50` |
| **[code]** `HMLAB_STORE_API_TOKEN` | `3579f14:store/server/hmlab.mjs:22` |
| **[code]** `HMLAB_STORE_API_URL` | `3579f14:store/server/hmlab.mjs:22` |
| **[code]** `HOST` | `c59af69:chart/app/build-runner.py:199`, `c59af69:chart/app/import-worker.py:163`, `c59af69:chart/app/import-worker.py:164` |
| **[code]** `IMPORT_ADDONS_PATH` | `c59af69:chart/app/import-worker.py:166`, `c59af69:chart/app/import-worker.py:178` |
| **[code]** `IMPORT_APPLY_KEY` | `c59af69:chart/app/import-worker.py:201` |
| **[code]** `IMPORT_APPLY_SHA256` | `c59af69:chart/app/import-worker.py:201` |
| **[code]** `IMPORT_HOST` | `c59af69:chart/app/import-worker.py:141`, `c59af69:chart/app/import-worker.py:210` |
| **[code]** `IMPORT_ID` | `c59af69:chart/app/import-worker.py:187` |
| **[code]** `IMPORT_KEY_PREFIX` | `c59af69:chart/app/import-worker.py:196` |
| **[code]** `IMPORT_MANAGED_RESTORE` | `c59af69:chart/app/import-worker.py:152`, `c59af69:chart/app/import-worker.py:155` |
| **[code]** `IMPORT_MAX_EXPANDED` | `c59af69:chart/app/import-worker.py:173`, `c59af69:chart/app/import-worker.py:202` |
| **[code]** `IMPORT_REVISION` | `c59af69:chart/app/import-worker.py:157`, `c59af69:chart/app/import-worker.py:187` |
| **[code]** `IMPORT_SOURCE_KEY` | `c59af69:chart/app/import-worker.py:172`, `c59af69:chart/app/import-worker.py:66` |
| **[code]** `IMPORT_SOURCE_SHA256` | `c59af69:chart/app/import-worker.py:172` |
| **[code]** `IMPORT_SOURCE_SIZE` | `c59af69:chart/app/import-worker.py:66`, `c59af69:chart/app/import-worker.py:68` |
| **[code]** `IMPORT_STAGING` | `c59af69:chart/app/import-worker.py:152` |
| **[code]** `KUBECONFIG` | `c59af69:infra/hmlab/register-github-app.mjs:23` |
| **[code]** `LIVE_UI` | `c59af69:ui-preview/server.mjs:30` |
| **[code]** `LOCALAPPDATA` | `c59af69:scripts/python.sh:12` |
| **[code]** `MANAGED_SAAS_RELEASES` | `c59af69:chart/app/server.mjs:168`, `c59af69:chart/templates/setup.yaml:258` |
| **[code]** `MANAGED_SAAS_TOKEN` | `c59af69:chart/app/server.mjs:117`, `c59af69:chart/app/server.mjs:167`, `c59af69:chart/templates/setup.yaml:253` |
| **[code]** `NAMESPACE` | `767d0c0:runtime/cloud-live-server.mjs:9`, `c59af69:chart/app/builds.mjs:434`, `c59af69:chart/app/github.mjs:35`, `c59af69:chart/app/project-status.mjs:29`, `c59af69:chart/app/server.mjs:107`, `c59af69:chart/app/server.mjs:37`, `c59af69:chart/templates/setup.yaml:289`, `c59af69:scripts/envoy-connect-check.mjs:5`, `c59af69:scripts/envoy-only-pilot-ops.mjs:11`, `c59af69:scripts/envoy-staging-check.mjs:4` |
| **[code]** `NODE_ENV` | `3579f14:store/server/app.mjs:29`, `3579f14:store/server/hmlab.mjs:4`, `3579f14:store/server/mail.mjs:34` |
| **[code]** `ODOO_CONNECT_KEY` | `c59af69:chart/app/server.mjs:136`, `c59af69:chart/templates/setup.yaml:357` |
| **[code]** `ODOO_VERSION` | `c59af69:chart/app/backup-worker.py:92`, `c59af69:chart/app/import-worker.py:123`, `c59af69:chart/app/import-worker.py:173`, `c59af69:chart/app/import-worker.py:187`, `c59af69:chart/app/import-worker.py:202` |
| **[code]** `PASSWORD` | `c59af69:chart/app/build-runner.py:199`, `c59af69:chart/app/import-worker.py:165`, `c59af69:infra/hmlab/odoo-addon-test.yaml:55`, `c59af69:infra/hmlab/odoo-pilot.yaml:104`, `c59af69:infra/hmlab/odoo-shared-state-test.yaml:19`, `c59af69:infra/hmlab/odoo-shared-state-test.yaml:59`, `c59af69:infra/hmlab/odoov20-restore-odoo.yaml:47` |
| **[code]** `PATH` | `767d0c0:scripts/check.py:12`, `767d0c0:scripts/validate_terraform.py:10`, `c59af69:chart/app/managed-saas.mjs:226` |
| **[code]** `PG_CA_PATH` | `3579f14:store/server/db.mjs:8` |
| **[code]** `PGHOST` | `3579f14:store/server/db.mjs:5`, `c59af69:chart/app/import-worker.py:164` |
| **[code]** `PGPASSWORD` | `c59af69:chart/app/import-worker.py:165` |
| **[code]** `PILOT_ODOO_CONNECT_KEY` | `c59af69:chart/app/server.mjs:132`, `c59af69:chart/templates/setup.yaml:312` |
| **[code]** `PILOT_PROVIDER_URL` | `3579f14:store/provisioner/smoke.mjs:13` |
| **[code]** `PILOT_RETRY_ORDER_ID` | `3579f14:store/provisioner/smoke.mjs:31` |
| **[code]** `PILOT_TEST_DATABASE_URL` | `3579f14:store/provisioner/smoke.mjs:12` |
| **[code]** `PLATFORM_TEST_PYTHON` | `767d0c0:scripts/check.py:8` |
| **[code]** `POD_NAME` | `767d0c0:runtime/cloud-live-server.mjs:13`, `767d0c0:runtime/cloud-live-server.mjs:17` |
| **[code]** `POD_NAMESPACE` | `3579f14:store/provisioner/pilot.yaml:85`, `3579f14:store/provisioner/provider.mjs:7` |
| **[code]** `POD_UID` | `767d0c0:runtime/cloud-live-server.mjs:14`, `767d0c0:runtime/cloud-live-server.mjs:17` |
| **[code]** `PORT` | `3579f14:store/server/index.mjs:7`, `c59af69:ui-preview/server.mjs:30` |
| **[code]** `PORTAL_CATALOG_HOST` | `c59af69:chart/app/server.mjs:103`, `c59af69:chart/templates/setup.yaml:269` |
| **[code]** `PORTAL_CATALOG_PASSWORD` | `c59af69:chart/templates/setup.yaml:276` |
| **[code]** `PORTAL_CATALOG_USER` | `c59af69:chart/templates/setup.yaml:271` |
| **[code]** `PORTAL_DEPLOYMENT` | `767d0c0:runtime/cloud-live-server.mjs:9`, `767d0c0:scripts/deployment_bundle.py:56`, `c59af69:chart/app/project-status.mjs:29`, `c59af69:chart/templates/setup.yaml:287` |
| **[code]** `POSTGRES_DB` | `c59af69:infra/hmlab/odoo-pilot.yaml:26` |
| **[code]** `POSTGRES_PASSWORD` | `c59af69:infra/hmlab/odoo-pilot.yaml:28` |
| **[code]** `POSTGRES_USER` | `c59af69:infra/hmlab/odoo-pilot.yaml:24` |
| **[code]** `PREVIEW_ROOT` | `c59af69:ui-preview/server.mjs:30` |
| **[code]** `PREVIOUS_MODULES` | `c59af69:chart/app/build-runner.py:225` |
| **[code]** `PROJECT_CLOUDFLARE_DNS_TOKEN` | `c59af69:chart/app/server.mjs:133`, `c59af69:chart/templates/setup.yaml:340`, `c59af69:scripts/envoy-only-pilot-ops.mjs:41`, `c59af69:scripts/envoy-only-pilot-ops.mjs:53`, `c59af69:scripts/envoy-only-pilot-ops.mjs:79` |
| **[code]** `PROJECT_CONNECT_KEY` | `767d0c0:runtime/cloud-live-server.mjs:22`, `c59af69:chart/app/server.mjs:134`, `c59af69:chart/templates/setup.yaml:320`, `c59af69:scripts/envoy-only-pilot-ops.mjs:36` |
| **[code]** `PROVIDER_TOKEN` | `3579f14:store/provisioner/pilot.yaml:87`, `3579f14:store/provisioner/provider.mjs:8` |
| **[code]** `REGISTRY_HTTP_ADDR` | `c59af69:infra/registry/chart/templates/registry.yaml:50` |
| **[code]** `REGISTRY_HTTP_HOST` | `c59af69:infra/registry/chart/templates/registry.yaml:52` |
| **[code]** `REGISTRY_HTTP_SECRET` | `c59af69:infra/registry/chart/templates/registry.yaml:54` |
| **[code]** `REGISTRY_STORAGE_FILESYSTEM_ROOTDIRECTORY` | `c59af69:infra/registry/chart/templates/registry.yaml:59` |
| **[code]** `REQUIRE_CLIENT_IPS` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:57`, `c59af69:sftp-gateway/main.mjs:7` |
| **[code]** `RESTORE_TEST_PASSWORD` | `c59af69:infra/hmlab/odoov20-restore-odoo.yaml:52` |
| **[code]** `SAAS_` | `c59af69:chart/app/project-imports.mjs:195` |
| **[code]** `SAAS_BOOTSTRAP_MODULE` | `c59af69:chart/app/build-runner.py:209` |
| **[code]** `SAAS_COMPANY` | `c59af69:chart/app/build-runner.py:269` |
| **[code]** `SAAS_LOGIN` | `c59af69:chart/app/build-runner.py:261`, `c59af69:chart/app/build-runner.py:269`, `c59af69:chart/app/build-runner.py:270`, `c59af69:chart/app/import-worker.py:213`, `c59af69:chart/app/import-worker.py:218`, `c59af69:chart/app/import-worker.py:230` |
| **[code]** `SAAS_PACKAGE_READER_TOKEN` | `c59af69:chart/app/server.mjs:151`, `c59af69:chart/templates/setup.yaml:262` |
| **[code]** `SAAS_PASSWORD` | `c59af69:chart/app/build-runner.py:270`, `c59af69:chart/app/import-worker.py:231` |
| **[code]** `SAAS_RUNTIME_NAMESPACE` | `c59af69:chart/app/server.mjs:122`, `c59af69:chart/app/server.mjs:156`, `c59af69:chart/templates/setup.yaml:238` |
| **[code]** `SAAS_RUNTIME_SHELL` | `c59af69:chart/app/server.mjs:123`, `c59af69:chart/templates/setup.yaml:240` |
| **[code]** `SAAS_SEED_SHA256` | `c59af69:chart/app/build-runner.py:197`, `c59af69:chart/app/build-runner.py:208` |
| **[code]** `SAAS_STORE_REPORT_TOKEN` | `c59af69:chart/app/server.mjs:162`, `c59af69:chart/templates/setup.yaml:246` |
| **[code]** `SAAS_STORE_REPORT_URL` | `c59af69:chart/app/server.mjs:161`, `c59af69:chart/templates/setup.yaml:244` |
| **[code]** `SETUP_PASSWORD` | `767d0c0:runtime/cloud-live-server.mjs:22`, `c59af69:chart/app/server.mjs:32`, `c59af69:chart/templates/setup.yaml:282`, `c59af69:scripts/envoy-connect-check.mjs:9`, `c59af69:scripts/envoy-only-pilot-ops.mjs:60`, `c59af69:scripts/envoy-only-pilot-ops.mjs:74`, `c59af69:scripts/envoy-staging-check.mjs:5` |
| **[code]** `SFTP_GATEWAY_TOKEN` | `c59af69:chart/app/import-sftp.mjs:20`, `c59af69:chart/templates/setup.yaml:349` |
| **[code]** `SMTP_URL` | `3579f14:store/server/mail.mjs:33`, `3579f14:store/server/mail.mjs:34` |
| **[code]** `SNAPSHOT_CONTEXT` | `767d0c0:workers/build_snapshot.py:283` |
| **[code]** `SNAPSHOT_FRESH` | `767d0c0:workers/build_snapshot.py:300` |
| **[code]** `SNAPSHOT_MAX_BYTES` | `767d0c0:workers/build_snapshot.py:302` |
| **[code]** `SNAPSHOT_SCRATCH_BYTES` | `767d0c0:workers/build_snapshot.py:302` |
| **[code]** `SNAPSHOT_STORE` | `767d0c0:workers/build_snapshot.py:282` |
| **[code]** `SNAPSHOT_TIMEOUT` | `767d0c0:workers/build_snapshot.py:300` |
| **[code]** `STAGING_CAPACITY_BYTES` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:55`, `c59af69:sftp-gateway/main.mjs:7` |
| **[code]** `STORE_ACCEPT_REQUESTS` | `3579f14:store/server/app.mjs:22`, `3579f14:store/server/app.mjs:23` |
| **[code]** `STORE_CSP_REPORTS` | `3579f14:store/server/app.mjs:41` |
| **[code]** `STORE_MAIL_FROM` | `3579f14:store/server/mail.mjs:33`, `3579f14:store/server/mail.mjs:36` |
| **[code]** `STORE_MANAGED_TEST_EMAIL` | `3579f14:store/server/app.mjs:27` |
| **[code]** `STORE_ODOO_DOMAIN` | `3579f14:store/server/app.mjs:106`, `3579f14:store/server/app.mjs:476`, `3579f14:store/server/app.mjs:536` |
| **[code]** `STORE_ORIGIN` | `3579f14:store/server/app.mjs:24`, `3579f14:store/server/mail.mjs:37`, `3579f14:store/server/worker.mjs:7` |
| **[code]** `STORE_PILOT_EMAIL` | `3579f14:store/server/app.mjs:26` |
| **[code]** `STORE_PREVIEW` | `3579f14:store/server/app.mjs:21` |
| **[code]** `STORE_REPORT_TOKEN` | `3579f14:store/chart/templates/store.yaml:43`, `3579f14:store/server/app.mjs:281` |
| **[code]** `STORE_TENANT_ACCESS_KEY` | `3579f14:store/server/app.mjs:270`, `3579f14:store/server/worker.mjs:8` |
| **[code]** `STORE_TRUST_PROXY` | `3579f14:store/server/app.mjs:34` |
| **[code]** `TENANT_COMPANY` | `3579f14:store/provisioner/restore.sh:21` |
| **[code]** `TENANT_EMAIL` | `3579f14:store/provisioner/restore.sh:22`, `3579f14:store/provisioner/restore.sh:23` |
| **[code]** `TENANT_HOST` | `3579f14:store/provisioner/restore.sh:17` |
| **[code]** `TENANT_PASSWORD` | `3579f14:store/provisioner/restore.sh:24` |
| **[code]** `USER` | `c59af69:chart/app/build-runner.py:199`, `c59af69:chart/app/project-shell.mjs:16` |

## Helm values paths read directly

**[code]** Direct `.Values` accesses in the scanned chart templates. Templates also alias values before accessing nested fields. The YAML key index below includes values not accessed through a literal `.Values` expression. Evidence — the matching template lines.

| Path | Source |
| --- | --- |
| **[code]** `auth.existingSecret` | `c59af69:chart/templates/setup.yaml:285` |
| **[code]** `authSecret` | `c59af69:infra/registry/chart/templates/registry.yaml:118`, `c59af69:infra/registry/chart/templates/registry.yaml:57` |
| **[code]** `baseDomain` | `c59af69:chart/templates/project-proxy-policy.yaml:32`, `c59af69:chart/templates/setup.yaml:100`, `c59af69:chart/templates/setup.yaml:3`, `c59af69:chart/templates/setup.yaml:96` |
| **[code]** `catalog` | `c59af69:chart/templates/setup.yaml:2` |
| **[code]** `cnpgCluster` | `3579f14:store/chart/templates/schema.yaml:33` |
| **[code]** `envoyNamespace` | `c59af69:ui-preview/chart/templates/preview.yaml:104` |
| **[code]** `gateway` | `c59af69:chart/templates/project-proxy-policy.yaml:24`, `c59af69:chart/templates/setup.yaml:210` |
| **[code]** `gateway.dataPlaneNamespace` | `c59af69:infra/registry/chart/templates/registry.yaml:144` |
| **[code]** `gateway.enabled` | `c59af69:chart/templates/setup.yaml:457` |
| **[code]** `gateway.httpListener` | `c59af69:chart/templates/project-proxy-policy.yaml:35`, `c59af69:chart/templates/setup.yaml:515` |
| **[code]** `gateway.httpsListener` | `c59af69:chart/templates/setup.yaml:468`, `c59af69:chart/templates/setup.yaml:96` |
| **[code]** `gateway.listener` | `c59af69:infra/registry/chart/templates/registry.yaml:148`, `c59af69:ui-preview/chart/templates/preview.yaml:78` |
| **[code]** `gateway.name` | `c59af69:chart/templates/project-proxy-policy.yaml:34`, `c59af69:chart/templates/setup.yaml:466`, `c59af69:chart/templates/setup.yaml:513`, `c59af69:chart/templates/setup.yaml:96`, `c59af69:infra/registry/chart/templates/registry.yaml:161`, `c59af69:ui-preview/chart/templates/preview.yaml:76` |
| **[code]** `gateway.namespace` | `c59af69:chart/templates/project-proxy-policy.yaml:30`, `c59af69:chart/templates/setup.yaml:467`, `c59af69:chart/templates/setup.yaml:514`, `c59af69:chart/templates/setup.yaml:96`, `c59af69:infra/registry/chart/templates/registry.yaml:162`, `c59af69:ui-preview/chart/templates/preview.yaml:77` |
| **[code]** `gateway.redirect` | `c59af69:chart/templates/setup.yaml:504` |
| **[code]** `github` | `c59af69:chart/templates/setup.yaml:302`, `c59af69:chart/templates/setup.yaml:94` |
| **[code]** `github.addonPilot` | `c59af69:chart/templates/github-workload-rbac.yaml:27`, `c59af69:chart/templates/setup.yaml:141`, `c59af69:chart/templates/setup.yaml:356` |
| **[code]** `github.addonPilot.workloadDeployment` | `c59af69:chart/templates/github-workload-rbac.yaml:37` |
| **[code]** `github.addonPilot.workloadNamespace` | `c59af69:chart/templates/github-workload-rbac.yaml:33`, `c59af69:chart/templates/github-workload-rbac.yaml:47` |
| **[code]** `github.enabled` | `c59af69:chart/templates/github-workload-rbac.yaml:1`, `c59af69:chart/templates/github-workload-rbac.yaml:27`, `c59af69:chart/templates/infrastructure-reader.yaml:1`, `c59af69:chart/templates/setup.yaml:135`, `c59af69:chart/templates/setup.yaml:293`, `c59af69:chart/templates/setup.yaml:302`, `c59af69:chart/templates/setup.yaml:311` |
| **[code]** `github.existingSecret` | `c59af69:chart/templates/setup.yaml:298` |
| **[code]** `github.host` | `c59af69:chart/templates/setup.yaml:311` |
| **[code]** `github.login.existingSecret` | `c59af69:chart/templates/setup.yaml:307` |
| **[code]** `github.provisioning` | `767d0c0:scripts/cloud_overlay.py:85`, `c59af69:chart/templates/project-backups.yaml:1`, `c59af69:chart/templates/project-provisioning.yaml:1`, `c59af69:chart/templates/project-provisioning.yaml:267`, `c59af69:chart/templates/project-proxy-policy.yaml:1`, `c59af69:chart/templates/project-proxy-policy.yaml:23`, `c59af69:chart/templates/setup.yaml:166`, `c59af69:chart/templates/setup.yaml:174`, `c59af69:chart/templates/setup.yaml:319` |
| **[code]** `github.provisioning.backups` | `c59af69:chart/templates/setup.yaml:347`, `c59af69:chart/templates/setup.yaml:394`, `c59af69:chart/templates/setup.yaml:401`, `c59af69:chart/templates/setup.yaml:426`, `c59af69:chart/templates/setup.yaml:436` |
| **[code]** `github.provisioning.checkLocalCapacity` | `c59af69:chart/templates/setup.yaml:170` |
| **[code]** `github.provisioning.shellEnabled` | `c59af69:chart/templates/setup.yaml:470` |
| **[code]** `github.workloadDeployment` | `c59af69:chart/templates/github-workload-rbac.yaml:1`, `c59af69:chart/templates/github-workload-rbac.yaml:10` |
| **[code]** `github.workloadNamespace` | `c59af69:chart/templates/github-workload-rbac.yaml:1`, `c59af69:chart/templates/github-workload-rbac.yaml:17`, `c59af69:chart/templates/github-workload-rbac.yaml:6` |
| **[code]** `host` | `c59af69:infra/registry/chart/templates/registry.yaml:148`, `c59af69:infra/registry/chart/templates/registry.yaml:53`, `c59af69:ui-preview/chart/templates/preview.yaml:74` |
| **[code]** `hostKeySecret` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:70` |
| **[code]** `image` | `3579f14:store/chart/templates/schema.yaml:25`, `c59af69:chart/templates/setup.yaml:231`, `c59af69:sftp-gateway/chart/templates/gateway.yaml:41`, `c59af69:ui-preview/chart/templates/preview.yaml:36` |
| **[code]** `imagePullSecret` | `3579f14:store/chart/templates/schema.yaml:20` |
| **[code]** `imagePullSecrets` | `767d0c0:scripts/react_ui.py:39`, `c59af69:sftp-gateway/chart/templates/gateway.yaml:36` |
| **[code]** `initializeSchema` | `3579f14:store/chart/templates/schema.yaml:1` |
| **[code]** `installation` | `767d0c0:scripts/react_ui.py:40`, `767d0c0:scripts/react_ui.py:43` |
| **[code]** `legacyRoute.host` | `c59af69:infra/registry/chart/templates/registry.yaml:149` |
| **[code]** `legacyRoute.listener` | `c59af69:infra/registry/chart/templates/registry.yaml:150` |
| **[code]** `live.enabled` | `c59af69:ui-preview/chart/templates/preview.yaml:42`, `c59af69:ui-preview/chart/templates/preview.yaml:80` |
| **[code]** `live.serve` | `c59af69:ui-preview/chart/templates/preview.yaml:42` |
| **[code]** `loadBalancer.annotations` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:90` |
| **[code]** `loadBalancer.enabled` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:5`, `c59af69:sftp-gateway/chart/templates/gateway.yaml:84` |
| **[code]** `managedSaasReleases` | `c59af69:chart/templates/setup.yaml:259` |
| **[code]** `managedSaasSecret` | `c59af69:chart/templates/setup.yaml:216`, `c59af69:chart/templates/setup.yaml:252`, `c59af69:chart/templates/setup.yaml:379`, `c59af69:chart/templates/setup.yaml:409` |
| **[code]** `portalHost` | `c59af69:chart/templates/setup.yaml:3` |
| **[code]** `portalNamespace` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:116` |
| **[code]** `portalRelease` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:118` |
| **[code]** `postgres` | `c59af69:chart/templates/setup.yaml:100` |
| **[code]** `postgres.clusterName` | `c59af69:chart/templates/setup.yaml:133` |
| **[code]** `proxyImage` | `c59af69:infra/registry/chart/templates/registry.yaml:82` |
| **[code]** `registryImage` | `c59af69:infra/registry/chart/templates/registry.yaml:48` |
| **[code]** `requireClientIPs` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:5`, `c59af69:sftp-gateway/chart/templates/gateway.yaml:58` |
| **[code]** `resources` | `c59af69:chart/templates/setup.yaml:377`, `c59af69:infra/registry/chart/templates/registry.yaml:71`, `c59af69:ui-preview/chart/templates/preview.yaml:46` |
| **[code]** `saasPackageReaderSecret` | `c59af69:chart/templates/setup.yaml:261` |
| **[code]** `saasRuntimeNamespace` | `c59af69:chart/templates/saas-runtime.yaml:1`, `c59af69:chart/templates/setup.yaml:237` |
| **[code]** `saasRuntimeShell` | `c59af69:chart/templates/saas-runtime.yaml:17`, `c59af69:chart/templates/setup.yaml:241` |
| **[code]** `saasStoreReportSecret` | `c59af69:chart/templates/setup.yaml:243` |
| **[code]** `saasStoreReportUrl` | `c59af69:chart/templates/setup.yaml:245` |
| **[code]** `sourceCIDRs` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:2` |
| **[code]** `stagingCapacityBytes` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:56` |
| **[code]** `stagingStorage` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:14` |
| **[code]** `storage.className` | `c59af69:infra/registry/chart/templates/registry.yaml:9` |
| **[code]** `storage.size` | `c59af69:infra/registry/chart/templates/registry.yaml:12` |
| **[code]** `storageClass` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:12` |
| **[code]** `tlsSecret` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:72` |
| **[code]** `tokenSecret` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:61` |
| **[code]** `vpnCIDRs` | `c59af69:sftp-gateway/chart/templates/gateway.yaml:2` |

## Runtime property index

**[code]** Direct property reads through identifiers such as `config`, `settings`, `githubConfig`, and `provisioning`. These are source references; some are internal runtime object properties rather than individually writable Helm keys. Evidence — the matching code lines.

| Property | Source |
| --- | --- |
| **[code]** `accessKey` | `c59af69:chart/app/backup-s3.mjs:19` |
| **[code]** `accessKeyIdKey` | `c59af69:chart/app/project-backups.mjs:40` |
| **[code]** `addonPilot` | `c59af69:chart/app/github.mjs:37`, `c59af69:chart/app/github.mjs:38` |
| **[code]** `addons.map` | `3579f14:store/provisioner/provider.mjs:94` |
| **[code]** `addonsPath` | `3579f14:store/provisioner/provider.mjs:148` |
| **[code]** `address` | `c59af69:chart/app/project-dns.mjs:30`, `c59af69:chart/app/project-dns.mjs:39`, `c59af69:chart/app/project-dns.mjs:55`, `c59af69:chart/app/project-dns.mjs:60` |
| **[code]** `allowedUsers.length` | `c59af69:chart/app/github.mjs:34` |
| **[code]** `allowedUsers.some` | `c59af69:chart/app/github.mjs:1374` |
| **[code]** `allowProduction` | `c59af69:chart/app/project-sftp-imports.mjs:129`, `c59af69:chart/app/project-sftp-imports.mjs:35`, `c59af69:chart/app/project-sftp-imports.mjs:92` |
| **[code]** `apiUrl` | `c59af69:chart/app/import-sftp.mjs:16` |
| **[code]** `backups` | `c59af69:chart/app/project-imports.mjs:35` |
| **[code]** `backups.enabled` | `c59af69:chart/app/builds.mjs:187`, `c59af69:chart/app/builds.mjs:219`, `c59af69:chart/app/project-delete.mjs:76` |
| **[code]** `branchDeletion.reconcileMissing` | `c59af69:chart/app/branch-delete.mjs:79` |
| **[code]** `bucket` | `767d0c0:runtime/cloud-live-io.mjs:72`, `c59af69:chart/app/backup-s3.mjs:12`, `c59af69:chart/app/project-backups.mjs:35`, `c59af69:chart/app/project-backups.mjs:8` |
| **[code]** `backups.preUpdateBackup` (default on; `false` disables the off-node pre-update backup and local dump pruning) | `chart/app/builds.mjs` `updateBackupRequired` |
| **[code]** `buildLocalSnapshots` (default 2, 1-10; Production rollback dumps kept on the local volume) | `chart/app/builds.mjs` `localSnapshots` |
| **[code]** `productionRuntime.cronThreads` (default 0, 0-4; new Production projects only) | `chart/app/production-runtime.mjs`, `chart/app/project-workload.mjs` |
| **[code]** `productionRuntime.smtpEgress` (default false; creates `<project>-smtp-egress` for new Production projects) | `chart/app/production-runtime.mjs`, `chart/app/project-workload.mjs` |
| **[code]** `stagingFreshData` (`rebuild` default: fresh Production copy only on Rebuild; `always`: on every Staging build) | `chart/app/builds.mjs` |
| **[code]** `buildInstallCheck` (`true` default: Production and Staging checks also try to install repository addons that are not installed yet, on the check copy, and show failures as warnings; `false`: skip) | `chart/app/builds.mjs`, `chart/app/build-runner.py` |
| **[code]** `stagingIdleDays` (`90` default: stop a Staging environment after this many days without a push or build, keeping its data; `0`: never stop) | `chart/app/staging-idle.mjs`, `chart/templates/project-provisioning.yaml` |
| **[code]** `buildLiveRollouts` (`true` default: when the check finds nothing to install or upgrade, Production and Staging roll out without maintenance or backups; `false`: always the full maintenance path) | `chart/app/builds.mjs` |
| **[code]** `buildBackupSize` | `c59af69:chart/app/builds.mjs:189`, `c59af69:chart/app/project-workload.mjs:143`, `c59af69:chart/app/staging-capacity.mjs:13`, `c59af69:chart/app/staging-capacity.mjs:50` |
| **[code]** `buildsEnabled` | `767d0c0:runtime/cloud-workloads.mjs:40`, `c59af69:chart/app/github.mjs:217`, `c59af69:chart/app/project-workload.mjs:140`, `c59af69:chart/app/project-workload.mjs:32`, `c59af69:chart/app/project-workload.mjs:81` |
| **[code]** `buildSnapshots` | `767d0c0:runtime/cloud-build-snapshots.mjs:35`, `767d0c0:runtime/cloud-build-snapshots.mjs:43`, `767d0c0:runtime/cloud-build-snapshots.mjs:67`, `767d0c0:runtime/cloud-build-snapshots.mjs:9` |
| **[code]** `buildSourceArchiveMaxMiB` | `c59af69:chart/app/builds.mjs:123` |
| **[code]** `buildTestDatabaseSize` | `767d0c0:runtime/cloud-workloads.mjs:13`, `c59af69:chart/app/builds.mjs:251`, `c59af69:chart/app/staging-capacity.mjs:51` |
| **[code]** `buildTimeoutSeconds` | `767d0c0:runtime/cloud-build-snapshots.mjs:81`, `c59af69:chart/app/builds.mjs:279` |
| **[code]** `caKey` | `767d0c0:runtime/cloud-portal.mjs:256`, `c59af69:chart/app/project-backups.mjs:44` |
| **[code]** `caSecret` | `767d0c0:runtime/cloud-live-io.mjs:53`, `767d0c0:runtime/cloud-live-server.mjs:19`, `767d0c0:runtime/cloud-portal.mjs:256`, `c59af69:chart/app/backup-s3.mjs:24`, `c59af69:chart/app/project-backups.mjs:42`, `c59af69:chart/app/project-backups.mjs:44` |
| **[code]** `caSHA256` | `767d0c0:runtime/cloud-live-io.mjs:53`, `767d0c0:runtime/cloud-portal.mjs:256` |
| **[code]** `checkLocalCapacity` | `767d0c0:runtime/cloud-workloads.mjs:40`, `c59af69:chart/app/builds.mjs:158`, `c59af69:chart/app/builds.mjs:418`, `c59af69:chart/app/github.mjs:189`, `c59af69:chart/app/project-delete.mjs:58` |
| **[code]** `cloudflareDns` | `c59af69:chart/app/project-delete.mjs:181` |
| **[code]** `cloudNetwork` | `767d0c0:runtime/cloud-workloads.mjs:66` |
| **[code]** `cloudNetwork.reviewedForLive` | `767d0c0:runtime/cloud-workloads.mjs:65` |
| **[code]** `connectTicketVersion` | `c59af69:chart/app/odoo-releases.mjs:12`, `c59af69:chart/app/odoo-releases.mjs:18` |
| **[code]** `databaseInstances` | `767d0c0:runtime/cloud-workloads.mjs:39`, `c59af69:chart/app/github.mjs:217`, `c59af69:chart/app/infrastructure.mjs:337`, `c59af69:chart/app/project-workload.mjs:112`, `c59af69:chart/app/staging-capacity.mjs:110`, `c59af69:chart/app/staging-capacity.mjs:52`, `c59af69:chart/app/staging-capacity.mjs:75` |
| **[code]** `domain` | `3579f14:store/provisioner/provider.mjs:103` |
| **[code]** `enabled` | `767d0c0:runtime/cloud-portal.mjs:34`, `c59af69:chart/app/github.mjs:1603`, `c59af69:chart/app/github.mjs:32`, `c59af69:chart/app/project-backups.mjs:7`, `c59af69:chart/app/project-sftp-imports.mjs:10` |
| **[code]** `endpoint` | `767d0c0:runtime/cloud-live-io.mjs:52`, `767d0c0:runtime/cloud-live-io.mjs:72`, `c59af69:chart/app/backup-s3.mjs:10`, `c59af69:chart/app/project-backups.mjs:35` |
| **[code]** `existingSecret` | `c59af69:chart/app/project-backups.mjs:26` |
| **[code]** `gatewayDataPlaneNamespace` | `c59af69:chart/app/project-workload.mjs:92` |
| **[code]** `gatewayName` | `767d0c0:overlays/envoy/project-envoy.mjs:42`, `767d0c0:runtime/cloud-workloads.mjs:34`, `c59af69:chart/app/project-envoy.mjs:43`, `c59af69:chart/app/project-workload.mjs:157` |
| **[code]** `gatewayNamespace` | `767d0c0:overlays/envoy/project-envoy.mjs:42`, `767d0c0:runtime/cloud-workloads.mjs:34`, `767d0c0:runtime/cloud-workloads.mjs:70`, `c59af69:chart/app/project-envoy.mjs:43`, `c59af69:chart/app/project-workload.mjs:157`, `c59af69:chart/app/project-workload.mjs:92` |
| **[code]** `httpsListener` | `767d0c0:overlays/envoy/project-envoy.mjs:42`, `767d0c0:runtime/cloud-workloads.mjs:34`, `c59af69:chart/app/project-envoy.mjs:43`, `c59af69:chart/app/project-workload.mjs:157` |
| **[code]** `image` | `767d0c0:runtime/cloud-portal.mjs:261`, `c59af69:chart/app/project-backups.mjs:30` |
| **[code]** `importMaxUploadBytes` | `c59af69:chart/app/project-backups.mjs:66` |
| **[code]** `installation` | `767d0c0:runtime/cloud-live-io.mjs:148`, `767d0c0:runtime/cloud-live-server.mjs:31`, `767d0c0:runtime/cloud-live-server.mjs:9`, `767d0c0:runtime/cloud-portal.mjs:37`, `767d0c0:runtime/cloud-provisioner.mjs:186`, `767d0c0:runtime/cloud-workloads.mjs:29`, `767d0c0:runtime/cloud-workloads.mjs:45`, `767d0c0:runtime/cloud-workloads.mjs:46`, `767d0c0:runtime/cloud-workloads.mjs:68`, `767d0c0:runtime/cloud-workloads.mjs:69`, `767d0c0:runtime/cloud-workloads.mjs:70`, `767d0c0:scripts/portal_workload_preview.mjs:12` |
| **[code]** `installationId` | `c59af69:chart/app/github.mjs:1101`, `c59af69:chart/app/github.mjs:2078`, `c59af69:chart/app/github.mjs:34`, `c59af69:chart/app/github.mjs:87`, `c59af69:chart/app/github.mjs:91` |
| **[code]** `instances` | `c59af69:chart/app/server.mjs:318` |
| **[code]** `legacyProjectStorageClass` | `c59af69:chart/app/project-delete.mjs:9`, `c59af69:chart/app/project-workload.mjs:115`, `c59af69:chart/app/saas-sizing.mjs:33` |
| **[code]** `livePilotEmail` | `3579f14:store/provisioner/provider.mjs:193`, `3579f14:store/provisioner/provider.mjs:199`, `3579f14:store/provisioner/provider.mjs:207` |
| **[code]** `localVolumeRecycling` | `767d0c0:runtime/cloud-workloads.mjs:40`, `c59af69:chart/app/volume-recycling.mjs:9` |
| **[code]** `namespace` | `767d0c0:runtime/cloud-workloads.mjs:33`, `c59af69:chart/app/branch-delete.mjs:72`, `c59af69:chart/app/branch-delete.mjs:9`, `c59af69:chart/app/builds.mjs:54`, `c59af69:chart/app/github.mjs:190`, `c59af69:chart/app/github.mjs:193`, `c59af69:chart/app/github.mjs:210`, `c59af69:chart/app/project-imports.mjs:37`, `c59af69:chart/app/staging-capacity.mjs:97` |
| **[code]** `nginxImage` | `c59af69:chart/app/project-workload.mjs:205` |
| **[code]** `odooImage` | `3579f14:store/provisioner/provider.mjs:132`, `3579f14:store/provisioner/provider.mjs:147`, `3579f14:store/provisioner/provider.mjs:87`, `c59af69:chart/app/odoo-releases.mjs:4` |
| **[code]** `odooReleases` | `c59af69:chart/app/odoo-releases.mjs:3` |
| **[code]** `operatorDeployment` | `c59af69:chart/app/staging-capacity.mjs:43` |
| **[code]** `operatorNamespace` | `c59af69:chart/app/staging-capacity.mjs:43` |
| **[code]** `origin` | `767d0c0:runtime/cloud-live-server.mjs:46`, `767d0c0:runtime/cloud-portal.mjs:37`, `c59af69:chart/app/github.mjs:1407`, `c59af69:chart/app/github.mjs:153`, `c59af69:chart/app/github.mjs:1625`, `c59af69:chart/app/github.mjs:1665`, `c59af69:chart/app/github.mjs:1681`, `c59af69:chart/app/github.mjs:1685`, `c59af69:chart/app/github.mjs:1699`, `c59af69:chart/app/github.mjs:1706`, `c59af69:chart/app/github.mjs:1771`, `c59af69:chart/app/github.mjs:1844`, `c59af69:chart/app/github.mjs:1853`, `c59af69:chart/app/github.mjs:1879`, `c59af69:chart/app/github.mjs:1887`, `c59af69:chart/app/github.mjs:1910`, `c59af69:chart/app/github.mjs:2113`, `c59af69:chart/app/github.mjs:40`, `c59af69:chart/app/project-shell.mjs:24`, `c59af69:chart/app/project-status.mjs:68`, `c59af69:chart/app/project-workload.mjs:75`, `c59af69:chart/app/server.mjs:150`, `c59af69:chart/app/server.mjs:160`, `c59af69:chart/app/server.mjs:266`, `c59af69:chart/app/server.mjs:296`, `c59af69:scripts/envoy-connect-check.mjs:5`, `c59af69:scripts/envoy-only-pilot-ops.mjs:13`, `c59af69:scripts/envoy-only-pilot-ops.mjs:61` |
| **[code]** `origin.split` | `c59af69:chart/app/github.mjs:1360` |
| **[code]** `owner` | `c59af69:chart/app/github.mjs:1114`, `c59af69:chart/app/github.mjs:1150`, `c59af69:chart/app/github.mjs:118`, `c59af69:chart/app/github.mjs:122`, `c59af69:chart/app/github.mjs:127`, `c59af69:chart/app/github.mjs:1382`, `c59af69:chart/app/github.mjs:1404`, `c59af69:chart/app/github.mjs:1432`, `c59af69:chart/app/github.mjs:1529`, `c59af69:chart/app/github.mjs:1756`, `c59af69:chart/app/github.mjs:2037`, `c59af69:chart/app/github.mjs:2061`, `c59af69:chart/app/github.mjs:2078`, `c59af69:chart/app/github.mjs:2102`, `c59af69:chart/app/github.mjs:2193`, `c59af69:chart/app/github.mjs:34`, `c59af69:chart/app/github.mjs:394`, `c59af69:chart/app/github.mjs:409`, `c59af69:chart/app/github.mjs:808`, `c59af69:chart/app/github.mjs:814`, `c59af69:chart/app/github.mjs:873`, `c59af69:chart/app/project-shell.mjs:28`, `c59af69:scripts/envoy-connect-check.mjs:8`, `c59af69:scripts/envoy-only-pilot-ops.mjs:57`, `c59af69:scripts/envoy-only-pilot-ops.mjs:60`, `c59af69:scripts/envoy-only-pilot-ops.mjs:73` |
| **[code]** `owner.toLowerCase` | `c59af69:chart/app/github.mjs:1376`, `c59af69:chart/app/github.mjs:1416`, `c59af69:chart/app/github.mjs:1422`, `c59af69:chart/app/github.mjs:1522`, `c59af69:chart/app/github.mjs:156`, `c59af69:chart/app/github.mjs:1762`, `c59af69:chart/app/github.mjs:1763`, `c59af69:chart/app/github.mjs:2194`, `c59af69:chart/app/github.mjs:332`, `c59af69:chart/app/github.mjs:550`, `c59af69:chart/app/github.mjs:88`, `c59af69:chart/app/project-workload.mjs:75` |
| **[code]** `personal` | `c59af69:chart/app/github.mjs:127`, `c59af69:chart/app/github.mjs:2077`, `c59af69:chart/app/github.mjs:409`, `c59af69:chart/app/github.mjs:814` |
| **[code]** `pilotEmail` | `3579f14:store/provisioner/provider.mjs:193`, `3579f14:store/provisioner/provider.mjs:9` |
| **[code]** `platformNamespace` | `767d0c0:runtime/cloud-live-io.mjs:114`, `767d0c0:runtime/cloud-portal.mjs:118`, `767d0c0:runtime/cloud-portal.mjs:37`, `767d0c0:runtime/cloud-portal.mjs:63` |
| **[code]** `postgresImage` | `3579f14:store/provisioner/provider.mjs:123`, `767d0c0:runtime/cloud-workloads.mjs:33`, `c59af69:chart/app/builds.mjs:191`, `c59af69:chart/app/builds.mjs:375`, `c59af69:chart/app/project-delete.mjs:129`, `c59af69:chart/app/project-imports.mjs:166`, `c59af69:chart/app/project-workload.mjs:117` |
| **[code]** `prefix` | `767d0c0:runtime/cloud-live-io.mjs:76`, `767d0c0:runtime/cloud-portal.mjs:255`, `c59af69:chart/app/project-backups.mjs:35`, `c59af69:chart/app/project-backups.mjs:8` |
| **[code]** `prefix.replace` | `c59af69:chart/app/backup-s3.mjs:40`, `c59af69:chart/app/project-backups.mjs:140`, `c59af69:chart/app/project-backups.mjs:67`, `c59af69:chart/app/project-backups.mjs:76`, `c59af69:chart/app/project-backups.mjs:91` |
| **[code]** `project` | `c59af69:chart/app/github.mjs:37` |
| **[code]** `projectAccess` | `c59af69:chart/app/project-sftp-imports.mjs:40` |
| **[code]** `projectCapacity` | `767d0c0:runtime/cloud-workloads.mjs:39`, `c59af69:chart/app/staging-capacity.mjs:48` |
| **[code]** `projectCapacity.enabled` | `c59af69:chart/app/builds.mjs:376`, `c59af69:chart/app/infrastructure.mjs:321`, `c59af69:chart/app/project-workload.mjs:28`, `c59af69:chart/app/staging-capacity.mjs:109` |
| **[code]** `prometheusUrl` | `767d0c0:runtime/cloud-live-io.mjs:117`, `c59af69:chart/app/builds.mjs:174`, `c59af69:chart/app/github.mjs:1017`, `c59af69:chart/app/github.mjs:1018`, `c59af69:chart/app/github.mjs:1342`, `c59af69:chart/app/github.mjs:1941`, `c59af69:chart/app/github.mjs:1943`, `c59af69:chart/app/github.mjs:1970`, `c59af69:chart/app/github.mjs:1980`, `c59af69:chart/app/github.mjs:902`, `c59af69:chart/app/github.mjs:903`, `c59af69:chart/app/github.mjs:998`, `c59af69:chart/app/infrastructure.mjs:143`, `c59af69:chart/app/infrastructure.mjs:148`, `c59af69:chart/app/infrastructure.mjs:37`, `c59af69:chart/app/project-status.mjs:33`, `c59af69:chart/app/project-status.mjs:34`, `c59af69:chart/app/server.mjs:157`, `c59af69:chart/app/server.mjs:233`, `c59af69:chart/app/server.mjs:240`, `c59af69:chart/app/staging-capacity.mjs:100`, `c59af69:chart/app/staging-capacity.mjs:102` |
| **[code]** `provisioning` | `767d0c0:runtime/cloud-portal.mjs:251`, `767d0c0:runtime/cloud-workloads.mjs:31`, `c59af69:chart/app/branch-delete.mjs:9`, `c59af69:chart/app/builds.mjs:52`, `c59af69:chart/app/github.mjs:1069`, `c59af69:chart/app/github.mjs:148`, `c59af69:chart/app/github.mjs:1497`, `c59af69:chart/app/github.mjs:1602`, `c59af69:chart/app/github.mjs:1767`, `c59af69:chart/app/github.mjs:178`, `c59af69:chart/app/github.mjs:188`, `c59af69:chart/app/github.mjs:1901`, `c59af69:chart/app/github.mjs:2134`, `c59af69:chart/app/github.mjs:2176`, `c59af69:chart/app/github.mjs:248`, `c59af69:chart/app/github.mjs:259`, `c59af69:chart/app/github.mjs:379`, `c59af69:chart/app/github.mjs:464`, `c59af69:chart/app/github.mjs:577`, `c59af69:chart/app/github.mjs:719`, `c59af69:chart/app/github.mjs:723`, `c59af69:chart/app/github.mjs:798`, `c59af69:chart/app/github.mjs:804`, `c59af69:chart/app/github.mjs:871`, `c59af69:chart/app/infrastructure.mjs:320`, `c59af69:chart/app/project-imports.mjs:35`, `c59af69:chart/app/project-workload.mjs:26`, `c59af69:chart/app/project-workload.mjs:27`, `c59af69:chart/app/staging-capacity.mjs:96`, `c59af69:scripts/envoy-only-pilot-ops.mjs:79` |
| **[code]** `provisioning.backups` | `767d0c0:runtime/cloud-live-server.mjs:18`, `767d0c0:runtime/cloud-portal.mjs:252`, `c59af69:chart/app/project-backups.mjs:6`, `c59af69:chart/app/project-status.mjs:66` |
| **[code]** `provisioning.backups.bucket` | `767d0c0:runtime/cloud-portal.mjs:42` |
| **[code]** `provisioning.backups.endpoint` | `767d0c0:runtime/cloud-portal.mjs:42` |
| **[code]** `provisioning.backups.prefix` | `767d0c0:runtime/cloud-portal.mjs:44` |
| **[code]** `provisioning.backups.schedule` | `767d0c0:runtime/cloud-portal.mjs:172` |
| **[code]** `provisioning.backups.sftp.enabled` | `c59af69:chart/app/github.mjs:1345` |
| **[code]** `provisioning.backups.sftp.projectAccess` | `c59af69:chart/app/github.mjs:1345` |
| **[code]** `provisioning.baseDomain` | `767d0c0:runtime/cloud-portal.mjs:122`, `767d0c0:runtime/cloud-portal.mjs:139`, `767d0c0:scripts/portal_workload_preview.mjs:13`, `c59af69:chart/app/github.mjs:2076`, `c59af69:chart/app/github.mjs:249`, `c59af69:chart/app/github.mjs:337`, `c59af69:chart/app/github.mjs:512`, `c59af69:chart/app/github.mjs:609`, `c59af69:chart/app/github.mjs:727`, `c59af69:chart/app/github.mjs:861` |
| **[code]** `provisioning.baseDomain.split` | `767d0c0:runtime/cloud-portal.mjs:139` |
| **[code]** `provisioning.buildBackupSize` | `767d0c0:runtime/cloud-provisioner.mjs:200` |
| **[code]** `provisioning.buildsEnabled` | `767d0c0:runtime/cloud-portal.mjs:38`, `c59af69:chart/app/github.mjs:1134`, `c59af69:chart/app/github.mjs:1139`, `c59af69:chart/app/github.mjs:1466`, `c59af69:chart/app/github.mjs:262`, `c59af69:chart/app/github.mjs:424`, `c59af69:chart/app/github.mjs:436` |
| **[code]** `provisioning.buildSnapshots` | `767d0c0:runtime/cloud-lifecycle.mjs:99` |
| **[code]** `provisioning.buildSnapshots.maxArchiveBytes` | `767d0c0:runtime/cloud-portal.mjs:255` |
| **[code]** `provisioning.buildTestDatabaseSize` | `767d0c0:runtime/cloud-provisioner.mjs:200` |
| **[code]** `provisioning.cloudflareDns` | `c59af69:chart/app/github.mjs:1272`, `c59af69:chart/app/github.mjs:291`, `c59af69:chart/app/github.mjs:523`, `c59af69:chart/app/github.mjs:616`, `c59af69:chart/app/github.mjs:781`, `c59af69:scripts/envoy-only-pilot-ops.mjs:41`, `c59af69:scripts/envoy-only-pilot-ops.mjs:53` |
| **[code]** `provisioning.cloudflareDns.address` | `c59af69:chart/app/github.mjs:784` |
| **[code]** `provisioning.gatewayName` | `767d0c0:runtime/cloud-live-io.mjs:129` |
| **[code]** `provisioning.imagePullSecret` | `767d0c0:runtime/cloud-portal.mjs:260` |
| **[code]** `provisioning.namespace` | `767d0c0:runtime/cloud-live-io.mjs:114`, `767d0c0:runtime/cloud-live-server.mjs:10`, `767d0c0:runtime/cloud-portal.mjs:37`, `767d0c0:scripts/portal_workload_preview.mjs:11`, `c59af69:chart/app/github.mjs:149`, `c59af69:chart/app/github.mjs:1601`, `c59af69:chart/app/github.mjs:164`, `c59af69:chart/app/github.mjs:613`, `c59af69:chart/app/github.mjs:997`, `c59af69:chart/app/infrastructure.mjs:116`, `c59af69:chart/app/infrastructure.mjs:17`, `c59af69:chart/app/project-backups.mjs:9`, `c59af69:chart/app/project-shell.mjs:30`, `c59af69:chart/app/project-status.mjs:29`, `c59af69:chart/app/server.mjs:104`, `c59af69:chart/app/server.mjs:241`, `c59af69:chart/app/subscriptions.mjs:34`, `c59af69:scripts/envoy-only-pilot-ops.mjs:13` |
| **[code]** `provisioning.odooImage` | `767d0c0:runtime/cloud-portal.mjs:261` |
| **[code]** `provisioning.odooReleases` | `767d0c0:runtime/cloud-portal.mjs:261` |
| **[code]** `provisioning.odooReleases.map` | `767d0c0:scripts/portal_workload_preview.mjs:10` |
| **[code]** `provisioning.postgresImage` | `767d0c0:runtime/cloud-portal.mjs:261`, `c59af69:chart/app/project-backups.mjs:30` |
| **[code]** `provisioning.projectCapacity.enabled` | `c59af69:chart/app/github.mjs:392` |
| **[code]** `provisioning.proxy` | `767d0c0:runtime/cloud-portal.mjs:36` |
| **[code]** `provisioning.proxy.mode` | `767d0c0:runtime/cloud-portal.mjs:35`, `c59af69:chart/app/github.mjs:249`, `c59af69:chart/app/github.mjs:512`, `c59af69:chart/app/github.mjs:727` |
| **[code]** `provisioning.reservedNames` | `c59af69:chart/app/github.mjs:154` |
| **[code]** `provisioning.shellEnabled` | `c59af69:chart/app/github.mjs:1341`, `c59af69:chart/app/github.mjs:1765`, `c59af69:chart/app/project-shell.mjs:26` |
| **[code]** `provisioning.stagingCapacity` | `c59af69:chart/app/infrastructure.mjs:117` |
| **[code]** `provisioning.storageClass` | `767d0c0:runtime/cloud-portal.mjs:37`, `767d0c0:runtime/cloud-provisioner.mjs:186` |
| **[code]** `provisioning.storageSize` | `767d0c0:runtime/cloud-provisioner.mjs:200` |
| **[code]** `proxy.maxUploadMiB` | `767d0c0:overlays/envoy/project-envoy.mjs:83`, `c59af69:chart/app/project-envoy.mjs:84` |
| **[code]** `proxy.mode` | `767d0c0:runtime/cloud-workloads.mjs:36`, `c59af69:chart/app/project-workload.mjs:48` |
| **[code]** `region` | `c59af69:chart/app/backup-s3.mjs:14`, `c59af69:chart/app/project-backups.mjs:35` |
| **[code]** `runner` | `3579f14:store/provisioner/provider.mjs:93` |
| **[code]** `schedule` | `c59af69:chart/app/project-backups.mjs:178`, `c59af69:chart/app/project-backups.mjs:56` |
| **[code]** `scratchSize` | `c59af69:chart/app/project-backups.mjs:41`, `c59af69:chart/app/project-backups.mjs:43` |
| **[code]** `secretAccessKeyKey` | `c59af69:chart/app/project-backups.mjs:40` |
| **[code]** `secretKey` | `c59af69:chart/app/backup-s3.mjs:18` |
| **[code]** `seed.map` | `3579f14:store/provisioner/provider.mjs:139` |
| **[code]** `seedSha256` | `3579f14:store/provisioner/provider.mjs:134` |
| **[code]** `size` | `c59af69:chart/app/server.mjs:323` |
| **[code]** `snapshotWorkerConfigMap` | `767d0c0:runtime/cloud-build-snapshots.mjs:74` |
| **[code]** `stagingCapacity` | `767d0c0:runtime/cloud-workloads.mjs:39`, `c59af69:chart/app/builds.mjs:169`, `c59af69:chart/app/builds.mjs:377`, `c59af69:chart/app/staging-capacity.mjs:48`, `c59af69:chart/app/staging-capacity.mjs:9`, `c59af69:chart/app/staging-capacity.mjs:96` |
| **[code]** `stagingCapacity.enabled` | `c59af69:chart/app/builds.mjs:376`, `c59af69:chart/app/project-workload.mjs:28` |
| **[code]** `stateName` | `c59af69:chart/app/github.mjs:38` |
| **[code]** `storageClass` | `3579f14:store/provisioner/provider.mjs:125`, `767d0c0:runtime/cloud-workloads.mjs:102`, `c59af69:chart/app/github.mjs:202`, `c59af69:chart/app/github.mjs:207`, `c59af69:chart/app/github.mjs:215`, `c59af69:chart/app/project-delete.mjs:9`, `c59af69:chart/app/project-workload.mjs:138`, `c59af69:chart/app/project-workload.mjs:142`, `c59af69:chart/app/server.mjs:323`, `c59af69:chart/app/staging-capacity.mjs:11`, `c59af69:chart/app/staging-capacity.mjs:70`, `c59af69:chart/app/volume-recycling.mjs:8` |
| **[code]** `storageSize` | `767d0c0:runtime/cloud-workloads.mjs:102`, `c59af69:chart/app/github.mjs:206`, `c59af69:chart/app/project-workload.mjs:115`, `c59af69:chart/app/project-workload.mjs:138`, `c59af69:chart/app/staging-capacity.mjs:12`, `c59af69:chart/app/staging-capacity.mjs:50` |
| **[code]** `template` | `3579f14:store/provisioner/provider.mjs:188`, `3579f14:store/provisioner/provider.mjs:193` |
| **[code]** `timeoutSeconds` | `c59af69:chart/app/project-backups.mjs:27` |
| **[code]** `workloadDeployment` | `c59af69:chart/app/github.mjs:37` |
| **[code]** `workloadNamespace` | `c59af69:chart/app/github.mjs:37` |
| **[code]** `zoneId` | `c59af69:chart/app/project-dns.mjs:16`, `c59af69:chart/app/project-dns.mjs:4`, `c59af69:chart/app/project-dns.mjs:53` |

## Checked-in Helm value keys by file

**[code]** The tables include YAML leaf paths and empty collections parsed from the named Git blobs. Paths use JSON Pointer escapes (`~1` for `/` and `~0` for `~`). `[]` indicates a repeated array item. Evidence — `git ls-tree -r --name-only REF`, `git show REF:PATH`, and PyYAML 6.0.1.

<details>
<summary>3579f14:store/chart/values.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/acceptRequests` | boolean |
| **[code]** `/cnpgCluster` | string |
| **[code]** `/cspReportOnly` | boolean |
| **[code]** `/databaseCaSecret` | string |
| **[code]** `/databaseSecret` | string |
| **[code]** `/gateway/hsts` | string |
| **[code]** `/gateway/listener` | string |
| **[code]** `/gateway/name` | string |
| **[code]** `/gateway/namespace` | string |
| **[code]** `/hmlabSecret` | string |
| **[code]** `/host` | string |
| **[code]** `/image` | string |
| **[code]** `/imagePullSecret` | string |
| **[code]** `/initializeSchema` | boolean |
| **[code]** `/managedHmlabSecret` | string |
| **[code]** `/managedTestEmail` | string |
| **[code]** `/preview` | boolean |
| **[code]** `/reportingSecret` | string |
| **[code]** `/smtpSecret` | string |

</details>

<details>
<summary>3579f14:store/values-hmlab.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/acceptRequests` | boolean |
| **[code]** `/cnpgCluster` | string |
| **[code]** `/hmlabSecret` | string |
| **[code]** `/host` | string |
| **[code]** `/image` | string |
| **[code]** `/imagePullSecret` | string |
| **[code]** `/preview` | boolean |
| **[code]** `/reportingSecret` | string |
| **[code]** `/smtpSecret` | string |

</details>

<details>
<summary>c59af69:chart/values.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/auth/existingSecret` | string |
| **[code]** `/baseDomain` | string |
| **[code]** `/catalog/caSecret` | string |
| **[code]** `/catalog/enabled` | boolean |
| **[code]** `/catalog/existingSecret` | string |
| **[code]** `/catalog/host` | string |
| **[code]** `/catalog/image` | string |
| **[code]** `/catalog/imagePullSecret` | string |
| **[code]** `/gateway/enabled` | boolean |
| **[code]** `/gateway/hsts` | string |
| **[code]** `/gateway/httpListener` | string |
| **[code]** `/gateway/httpsListener` | string |
| **[code]** `/gateway/name` | string |
| **[code]** `/gateway/namespace` | string |
| **[code]** `/gateway/redirect` | boolean |
| **[code]** `/github/allowedUsers` | empty list |
| **[code]** `/github/enabled` | boolean |
| **[code]** `/github/existingSecret` | string |
| **[code]** `/github/installationId` | string |
| **[code]** `/github/linkExistingRepository` | boolean |
| **[code]** `/github/login/existingSecret` | string |
| **[code]** `/github/owner` | string |
| **[code]** `/github/personal` | boolean |
| **[code]** `/github/project` | string |
| **[code]** `/github/provisioning` | empty mapping |
| **[code]** `/github/workloadDeployment` | string |
| **[code]** `/github/workloadNamespace` | string |
| **[code]** `/image` | string |
| **[code]** `/managedSaasReleases` | empty mapping |
| **[code]** `/managedSaasSecret` | string |
| **[code]** `/portalHost` | string |
| **[code]** `/postgres/clusterName` | string |
| **[code]** `/postgres/image` | string |
| **[code]** `/postgres/instances` | integer |
| **[code]** `/postgres/size` | string |
| **[code]** `/postgres/storageClass` | string |
| **[code]** `/postgres/topologyKey` | string |
| **[code]** `/resources/limits/memory` | string |
| **[code]** `/resources/requests/cpu` | string |
| **[code]** `/resources/requests/memory` | string |
| **[code]** `/saasPackageReaderSecret` | string |
| **[code]** `/saasRuntimeNamespace` | string |
| **[code]** `/saasRuntimeShell` | boolean |
| **[code]** `/saasStoreReportSecret` | string |
| **[code]** `/saasStoreReportUrl` | string |

</details>

<details>
<summary>c59af69:infra/hmlab/monitoring/values.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/alertmanager/enabled` | boolean |
| **[code]** `/grafana/defaultDashboardsEnabled` | boolean |
| **[code]** `/grafana/grafana.ini/auth.anonymous/enabled` | boolean |
| **[code]** `/grafana/rbac/namespaced` | boolean |
| **[code]** `/grafana/rbac/useExistingRole` | string |
| **[code]** `/grafana/sidecar/dashboards/enabled` | boolean |
| **[code]** `/grafana/sidecar/dashboards/resource` | string |
| **[code]** `/grafana/sidecar/dashboards/searchNamespace` | string |
| **[code]** `/grafana/sidecar/datasources/resource` | string |
| **[code]** `/grafana/sidecar/datasources/searchNamespace` | string |
| **[code]** `/grafana/sidecar/datasources/uid` | string |
| **[code]** `/kube-state-metrics/collectorsExclude/[]` | string |
| **[code]** `/kubeControllerManager/enabled` | boolean |
| **[code]** `/kubeEtcd/enabled` | boolean |
| **[code]** `/kubeProxy/enabled` | boolean |
| **[code]** `/kubeScheduler/enabled` | boolean |
| **[code]** `/prometheus/prometheusSpec/podMonitorSelectorNilUsesHelmValues` | boolean |
| **[code]** `/prometheus/prometheusSpec/retention` | string |
| **[code]** `/prometheus/prometheusSpec/retentionSize` | string |
| **[code]** `/prometheus/prometheusSpec/securityContext/fsGroup` | integer |
| **[code]** `/prometheus/prometheusSpec/securityContext/runAsGroup` | integer |
| **[code]** `/prometheus/prometheusSpec/securityContext/runAsNonRoot` | boolean |
| **[code]** `/prometheus/prometheusSpec/securityContext/runAsUser` | integer |
| **[code]** `/prometheus/prometheusSpec/storageSpec/volumeClaimTemplate/spec/accessModes/[]` | string |
| **[code]** `/prometheus/prometheusSpec/storageSpec/volumeClaimTemplate/spec/resources/requests/storage` | string |
| **[code]** `/prometheus/prometheusSpec/storageSpec/volumeClaimTemplate/spec/storageClassName` | string |

</details>

<details>
<summary>c59af69:infra/registry/chart/values.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/authSecret` | string |
| **[code]** `/gateway/dataPlaneNamespace` | string |
| **[code]** `/gateway/listener` | string |
| **[code]** `/gateway/name` | string |
| **[code]** `/gateway/namespace` | string |
| **[code]** `/host` | string |
| **[code]** `/legacyRoute` | empty mapping |
| **[code]** `/proxyImage` | string |
| **[code]** `/registryImage` | string |
| **[code]** `/resources/limits/memory` | string |
| **[code]** `/resources/requests/cpu` | string |
| **[code]** `/resources/requests/memory` | string |
| **[code]** `/storage/className` | string |
| **[code]** `/storage/size` | string |

</details>

<details>
<summary>c59af69:infra/registry/values-hmlab.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/gateway/dataPlaneNamespace` | string |
| **[code]** `/gateway/listener` | string |
| **[code]** `/gateway/name` | string |
| **[code]** `/gateway/namespace` | string |
| **[code]** `/host` | string |
| **[code]** `/storage/className` | string |
| **[code]** `/storage/size` | string |

</details>

<details>
<summary>c59af69:sftp-gateway/chart/values.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/hostKeySecret` | string |
| **[code]** `/image` | string |
| **[code]** `/imagePullSecrets` | empty list |
| **[code]** `/loadBalancer/annotations` | empty mapping |
| **[code]** `/loadBalancer/enabled` | boolean |
| **[code]** `/portalNamespace` | string |
| **[code]** `/portalRelease` | string |
| **[code]** `/requireClientIPs` | boolean |
| **[code]** `/sourceCIDRs` | empty list |
| **[code]** `/stagingCapacityBytes` | integer |
| **[code]** `/stagingStorage` | string |
| **[code]** `/storageClass` | string |
| **[code]** `/tlsSecret` | string |
| **[code]** `/tokenSecret` | string |
| **[code]** `/vpnCIDRs` | empty list |

</details>

<details>
<summary>c59af69:ui-preview/chart/values.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/envoyNamespace` | string |
| **[code]** `/gateway/hsts` | string |
| **[code]** `/gateway/listener` | string |
| **[code]** `/gateway/name` | string |
| **[code]** `/gateway/namespace` | string |
| **[code]** `/host` | string |
| **[code]** `/image` | string |
| **[code]** `/live/enabled` | boolean |
| **[code]** `/live/serve` | boolean |
| **[code]** `/resources/limits/cpu` | string |
| **[code]** `/resources/limits/memory` | string |
| **[code]** `/resources/requests/cpu` | string |
| **[code]** `/resources/requests/memory` | string |

</details>

<details>
<summary>c59af69:ui-preview/environments/hmlab-live.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/live/enabled` | boolean |
| **[code]** `/live/serve` | boolean |

</details>

<details>
<summary>c59af69:values-hmlab-capacity.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/github/provisioning/branchDeletion/reconcileMissing` | boolean |
| **[code]** `/github/provisioning/localVolumeRecycling/enabled` | boolean |
| **[code]** `/github/provisioning/localVolumeRecycling/nodes/[]` | string |
| **[code]** `/github/provisioning/localVolumeRecycling/rootPath` | string |
| **[code]** `/github/provisioning/projectCapacity/enabled` | boolean |
| **[code]** `/github/provisioning/projectCapacity/environmentCpu` | string |
| **[code]** `/github/provisioning/stagingCapacity/buildBackupSize` | string |
| **[code]** `/github/provisioning/stagingCapacity/diskMountpoint` | string |
| **[code]** `/github/provisioning/stagingCapacity/diskReserve` | string |
| **[code]** `/github/provisioning/stagingCapacity/enabled` | boolean |
| **[code]** `/github/provisioning/stagingCapacity/environmentCpu` | string |
| **[code]** `/github/provisioning/stagingCapacity/environmentMemory` | string |
| **[code]** `/github/provisioning/stagingCapacity/maxPerProject` | integer |
| **[code]** `/github/provisioning/stagingCapacity/maxTotal` | integer |
| **[code]** `/github/provisioning/stagingCapacity/memoryReserve` | string |
| **[code]** `/github/provisioning/stagingCapacity/operatorDeployment` | string |
| **[code]** `/github/provisioning/stagingCapacity/operatorNamespace` | string |
| **[code]** `/github/provisioning/stagingCapacity/storageClass` | string |
| **[code]** `/github/provisioning/stagingCapacity/storageSize` | string |

</details>

<details>
<summary>c59af69:values-hmlab-catalog.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/catalog/caSecret` | string |
| **[code]** `/catalog/enabled` | boolean |
| **[code]** `/catalog/existingSecret` | string |
| **[code]** `/catalog/host` | string |
| **[code]** `/catalog/image` | string |
| **[code]** `/catalog/imagePullSecret` | string |
| **[code]** `/saasStoreReportSecret` | string |
| **[code]** `/saasStoreReportUrl` | string |

</details>

<details>
<summary>c59af69:values-hmlab-github.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/github/addonPilot` | boolean |
| **[code]** `/github/allowedUsers/[]` | string |
| **[code]** `/github/enabled` | boolean |
| **[code]** `/github/existingSecret` | string |
| **[code]** `/github/host` | string |
| **[code]** `/github/installationId` | string |
| **[code]** `/github/linkExistingRepository` | boolean |
| **[code]** `/github/owner` | string |
| **[code]** `/github/personal` | boolean |
| **[code]** `/github/prometheusUrl` | string |
| **[code]** `/github/provisioning/backups/allowedCIDR` | string |
| **[code]** `/github/provisioning/backups/bucket` | string |
| **[code]** `/github/provisioning/backups/caSecret` | string |
| **[code]** `/github/provisioning/backups/enabled` | boolean |
| **[code]** `/github/provisioning/backups/endpoint` | string |
| **[code]** `/github/provisioning/backups/existingSecret` | string |
| **[code]** `/github/provisioning/backups/importDatabaseSize` | string |
| **[code]** `/github/provisioning/backups/importMaxExpandedBytes` | integer |
| **[code]** `/github/provisioning/backups/importMaxUploadBytes` | integer |
| **[code]** `/github/provisioning/backups/importScratchSize` | string |
| **[code]** `/github/provisioning/backups/importTimeoutSeconds` | integer |
| **[code]** `/github/provisioning/backups/prefix` | string |
| **[code]** `/github/provisioning/backups/region` | string |
| **[code]** `/github/provisioning/backups/schedule` | string |
| **[code]** `/github/provisioning/backups/scratchSize` | string |
| **[code]** `/github/provisioning/backups/sftp/host` | string |
| **[code]** `/github/provisioning/backups/timeoutSeconds` | integer |
| **[code]** `/github/provisioning/buildBackupSize` | string |
| **[code]** `/github/provisioning/buildSourceArchiveMaxMiB` | integer |
| **[code]** `/github/provisioning/buildTestDatabaseSize` | string |
| **[code]** `/github/provisioning/buildTimeoutSeconds` | integer |
| **[code]** `/github/provisioning/buildsEnabled` | boolean |
| **[code]** `/github/provisioning/checkLocalCapacity` | boolean |
| **[code]** `/github/provisioning/cloudflareDns/address` | string |
| **[code]** `/github/provisioning/cloudflareDns/existingSecret` | string |
| **[code]** `/github/provisioning/cloudflareDns/zoneId` | string |
| **[code]** `/github/provisioning/databaseInstances` | integer |
| **[code]** `/github/provisioning/existingSecret` | string |
| **[code]** `/github/provisioning/gatewayDataPlaneNamespace` | string |
| **[code]** `/github/provisioning/legacyProjectStorageClass` | string |
| **[code]** `/github/provisioning/namespace` | string |
| **[code]** `/github/provisioning/nginxImage` | string |
| **[code]** `/github/provisioning/odooImage` | string |
| **[code]** `/github/provisioning/odooReleases/[]/addonsPath` | string |
| **[code]** `/github/provisioning/odooReleases/[]/edition` | string |
| **[code]** `/github/provisioning/odooReleases/[]/id` | string |
| **[code]** `/github/provisioning/odooReleases/[]/image` | string |
| **[code]** `/github/provisioning/odooReleases/[]/imagePullSecret` | string |
| **[code]** `/github/provisioning/odooReleases/[]/sharedStateConfigMap` | string |
| **[code]** `/github/provisioning/odooReleases/[]/version` | string |
| **[code]** `/github/provisioning/postgresImage` | string |
| **[code]** `/github/provisioning/proxy/envoyPolicy` | boolean |
| **[code]** `/github/provisioning/proxy/maxUploadMiB` | integer |
| **[code]** `/github/provisioning/proxy/mode` | string |
| **[code]** `/github/provisioning/proxy/redirectHTTP` | boolean |
| **[code]** `/github/provisioning/proxy/trustedProxyCIDRs/[]` | string |
| **[code]** `/github/provisioning/reservedNames/[]` | string |
| **[code]** `/github/provisioning/shellEnabled` | boolean |
| **[code]** `/github/provisioning/storageClass` | string |
| **[code]** `/github/provisioning/storageSize` | string |
| **[code]** `/github/workloadDeployment` | string |
| **[code]** `/github/workloadNamespace` | string |

</details>

<details>
<summary>c59af69:values-hmlab-platform-modules.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/github/provisioning/odooReleases/[]/addonsPath` | string |
| **[code]** `/github/provisioning/odooReleases/[]/edition` | string |
| **[code]** `/github/provisioning/odooReleases/[]/id` | string |
| **[code]** `/github/provisioning/odooReleases/[]/image` | string |
| **[code]** `/github/provisioning/odooReleases/[]/imagePullSecret` | string |
| **[code]** `/github/provisioning/odooReleases/[]/platformModulesInImage` | boolean |
| **[code]** `/github/provisioning/odooReleases/[]/version` | string |

</details>

<details>
<summary>c59af69:values-hmlab.yaml</summary>

| Path | Type |
| --- | --- |
| **[code]** `/auth/existingSecret` | string |
| **[code]** `/baseDomain` | string |
| **[code]** `/gateway/enabled` | boolean |
| **[code]** `/gateway/httpsListener` | string |
| **[code]** `/gateway/name` | string |
| **[code]** `/gateway/namespace` | string |
| **[code]** `/gateway/redirect` | boolean |
| **[code]** `/github/provisioning/httpsListener` | string |
| **[code]** `/portalHost` | string |
| **[code]** `/resources/limits/memory` | string |
| **[code]** `/resources/requests/cpu` | string |
| **[code]** `/resources/requests/memory` | string |

</details>

## Installer example and policy keys

**[code]** JSON paths from parsed installer examples. `[]` identifies a field reached through an array. Evidence — `git show 767d0c0:examples/<file>` and the named files below.

- **[code]** `767d0c0:examples/build-snapshots.config.json` — `bucket`, `endpoint`, `existingSecret`, `maxArchiveBytes`, `prefix`, `region`, `scratchSize`, `workerImage`.
- **[code]** `767d0c0:examples/deployment.policy.json` — `accountID`, `independentImagesVerified`, `mode`, `portalImage`, `reviewedCosts`, `reviewedPortalPermissions`, `schemaVersion`, `stateBackend`, `stateBackend.organization`, `stateBackend.workspace`.
- **[code]** `767d0c0:examples/digitalocean.config.json` — `backup`, `backup.bucket`, `backup.endpoint`, `backup.existingSecret`, `backup.region`, `baseDomain`, `context`, `dns`, `dns.existingSecret`, `dns.mode`, `email`, `github`, `github.existingSecret`, `github.owner`, `installation`, `plannedProductionProjects`, `plannedStagingEnvironments`, `platformDatabaseInstances`, `platformNamespace`, `productionDatabaseInstances`, `projectsNamespace`, `provider`, `registry`, `registry.destination`, `registry.pullSecret`, `schemaVersion`, `secretRefs`, `secretRefs.bootstrap`, `secretRefs.connect`, `stagingDatabaseInstances`, `storageClass`.
- **[code]** `767d0c0:examples/infrastructure.digitalocean.json` — `apiAllowedCidrs`, `clusterName`, `kubernetesVersion`, `nodeCount`, `nodeSize`, `region`, `registry`, `registry.mode`, `registry.name`, `registry.tier`, `schemaVersion`, `spaces`, `spaces.mode`, `spaces.name`, `spaces.region`, `vpcCidr`.
- **[code]** `767d0c0:examples/installer.policy.json` — `backupTrust`, `backupTrust.caKey`, `backupTrust.caSHA256`, `backupTrust.caSecret`, `backupTrust.mode`, `network`, `network.apiServerCIDRs`, `network.dnsNamespace`, `network.dnsSelector`, `network.dnsSelector.k8s-app`, `network.httpsCIDRs`, `network.reviewedForLive`, `network.webhookSourceCIDRs`, `schemaVersion`, `tls`, `tls.acmeDirectory`, `tls.dnsZone`, `tls.issuerName`, `tls.mode`, `tls.secretName`.
- **[code]** `767d0c0:examples/portal.policy.json` — `capacity`, `capacity.maxAgeSeconds`, `capacity.maxStagingPerProject`, `capacity.maxStagingTotal`, `capacity.reserve`, `capacity.reserve.cpu`, `capacity.reserve.ephemeral-storage`, `capacity.reserve.memory`, `database`, `database.checkSize`, `database.size`, `github`, `github.allowedUsers`, `github.installationId`, `github.personal`, `images`, `images.nginx`, `monitoring`, `monitoring.prometheusUrl`, `schemaVersion`, `snapshots`, `snapshots.maxArchiveBytes`, `snapshots.scratchSize`.

## Safe default examples

- **[code]** Store's development origin defaults to `http://127.0.0.1:4173`; the application requires an HTTPS `STORE_ORIGIN` in production. Evidence — `3579f14:store/server/app.mjs`, `store/Dockerfile`.
- **[code]** React standalone demo is local Vite only; packaged UI is built with the documented `npm run package` command. The Helm chart ships with live UI routing disabled until configured. Evidence — `c59af69:ui-preview/README.md`, `ui-preview/chart/values.yaml`, `ui-preview/environments/hmlab-live.yaml`.
- **[code]** Capped production and staging class selection and admission controls are in the lab overlays. Actual pool sizes and workload CPU limits should be read from Kubernetes. Evidence — `c59af69:values-hmlab-github.yaml`, `values-hmlab-capacity.yaml`, [live storage](03-infrastructure-inventory.md#storage-and-backup).

## Live Helm override and effective keys

**[cluster]** November 15, 2026. The live inventory compares `helm get values` to `helm get values --all` at each installed revision. It records paths, types and whether Helm stored an override at that leaf. The value bodies stayed in the read process. Evidence — [configuration commands](#configuration-evidence-commands).

| Release | Effective leaves | Stored override leaves |
| --- | ---: | ---: |
| **[cluster]** `cert-manager/cert-manager@1` | 210 | 1 |
| **[cluster]** `envoy-gateway-system/eg@1` | 91 | 0 |
| **[cluster]** `hmlab-monitoring/hmlab-monitor@2` | 2130 | 26 |
| **[cluster]** `hmlab-monitoring/hmlab-odoo-events@2` | 158 | 8 |
| **[cluster]** `hmlab-platform/hmlab-registry@5` | 15 | 9 |
| **[cluster]** `hmlab-platform/platform-setup@179` | 139 | 138 |
| **[cluster]** `hmlab-platform/platform-ui-preview@64` | 13 | 5 |
| **[cluster]** `hmlab-transfer/hmlab-sftp@4` | 16 | 12 |
| **[cluster]** `odootec-store/odootec-store@41` | 19 | 14 |

**[cluster]** “Stored override” means the exact leaf is present in release inputs. “Computed” means it appears only after Helm coalesces chart defaults and release inputs. A stored leaf can be absent from effective output, for example when an explicit null removes a chart default. Evidence — [configuration commands](#configuration-evidence-commands).

<details>
<summary>cert-manager/cert-manager@1</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/acmesolver/image/name` | string | Computed |
| **[cluster]** `/acmesolver/image/pullPolicy` | string | Computed |
| **[cluster]** `/acmesolver/image/repository` | string | Computed |
| **[cluster]** `/affinity` | empty mapping | Computed |
| **[cluster]** `/approveSignerNames/[]` | string | Computed |
| **[cluster]** `/cainjector/affinity` | empty mapping | Computed |
| **[cluster]** `/cainjector/config` | empty mapping | Computed |
| **[cluster]** `/cainjector/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/cainjector/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/cainjector/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/cainjector/enableServiceLinks` | boolean | Computed |
| **[cluster]** `/cainjector/enabled` | boolean | Computed |
| **[cluster]** `/cainjector/extraArgs` | empty list | Computed |
| **[cluster]** `/cainjector/extraEnv` | empty list | Computed |
| **[cluster]** `/cainjector/featureGates` | string | Computed |
| **[cluster]** `/cainjector/image/name` | string | Computed |
| **[cluster]** `/cainjector/image/pullPolicy` | string | Computed |
| **[cluster]** `/cainjector/image/repository` | string | Computed |
| **[cluster]** `/cainjector/networkPolicy/egress/[]/ports/[]/port` | integer | Computed |
| **[cluster]** `/cainjector/networkPolicy/egress/[]/ports/[]/protocol` | string | Computed |
| **[cluster]** `/cainjector/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/cainjector/networkPolicy/ingress/[]/ports/[]/port` | string | Computed |
| **[cluster]** `/cainjector/networkPolicy/ingress/[]/ports/[]/protocol` | string | Computed |
| **[cluster]** `/cainjector/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/cainjector/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/cainjector/podLabels` | empty mapping | Computed |
| **[cluster]** `/cainjector/replicaCount` | integer | Computed |
| **[cluster]** `/cainjector/resources` | empty mapping | Computed |
| **[cluster]** `/cainjector/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/cainjector/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/cainjector/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/cainjector/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/cainjector/serviceLabels` | empty mapping | Computed |
| **[cluster]** `/cainjector/strategy` | empty mapping | Computed |
| **[cluster]** `/cainjector/tolerations` | empty list | Computed |
| **[cluster]** `/cainjector/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/cainjector/volumeMounts` | empty list | Computed |
| **[cluster]** `/cainjector/volumes` | empty list | Computed |
| **[cluster]** `/clusterResourceNamespace` | string | Computed |
| **[cluster]** `/config` | empty mapping | Computed |
| **[cluster]** `/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/crds/enabled` | boolean | boolean |
| **[cluster]** `/crds/keep` | boolean | Computed |
| **[cluster]** `/creator` | string | Computed |
| **[cluster]** `/disableAutoApproval` | boolean | Computed |
| **[cluster]** `/dns01RecursiveNameservers` | string | Computed |
| **[cluster]** `/dns01RecursiveNameserversOnly` | boolean | Computed |
| **[cluster]** `/enableCertificateOwnerRef` | boolean | Computed |
| **[cluster]** `/enableServiceLinks` | boolean | Computed |
| **[cluster]** `/enabled` | boolean | Computed |
| **[cluster]** `/extraArgs` | empty list | Computed |
| **[cluster]** `/extraContainers` | empty list | Computed |
| **[cluster]** `/extraEnv` | empty list | Computed |
| **[cluster]** `/extraObjects` | empty list | Computed |
| **[cluster]** `/featureGates` | string | Computed |
| **[cluster]** `/global/commonLabels` | empty mapping | Computed |
| **[cluster]** `/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/global/leaderElection/namespace` | string | Computed |
| **[cluster]** `/global/logLevel` | integer | Computed |
| **[cluster]** `/global/nodeSelector` | empty mapping | Computed |
| **[cluster]** `/global/podSecurityPolicy/enabled` | boolean | Computed |
| **[cluster]** `/global/podSecurityPolicy/useAppArmor` | boolean | Computed |
| **[cluster]** `/global/priorityClassName` | string | Computed |
| **[cluster]** `/global/rbac/aggregateClusterRoles` | boolean | Computed |
| **[cluster]** `/global/rbac/create` | boolean | Computed |
| **[cluster]** `/hostAliases` | empty list | Computed |
| **[cluster]** `/image/name` | string | Computed |
| **[cluster]** `/image/pullPolicy` | string | Computed |
| **[cluster]** `/image/repository` | string | Computed |
| **[cluster]** `/imageNamespace` | string | Computed |
| **[cluster]** `/imageRegistry` | string | Computed |
| **[cluster]** `/ingressShim` | empty mapping | Computed |
| **[cluster]** `/installCRDs` | boolean | Computed |
| **[cluster]** `/livenessProbe/enabled` | boolean | Computed |
| **[cluster]** `/livenessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/livenessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/livenessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/livenessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/livenessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/maxConcurrentChallenges` | integer | Computed |
| **[cluster]** `/namespace` | string | Computed |
| **[cluster]** `/networkPolicy/egress/[]/ports/[]/port` | integer | Computed |
| **[cluster]** `/networkPolicy/egress/[]/ports/[]/protocol` | string | Computed |
| **[cluster]** `/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/networkPolicy/ingress/[]/ports/[]/port` | string | Computed |
| **[cluster]** `/networkPolicy/ingress/[]/ports/[]/protocol` | string | Computed |
| **[cluster]** `/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/podLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/podmonitor/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/podmonitor/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/podmonitor/endpointAdditionalProperties` | empty mapping | Computed |
| **[cluster]** `/prometheus/podmonitor/honorLabels` | boolean | Computed |
| **[cluster]** `/prometheus/podmonitor/interval` | string | Computed |
| **[cluster]** `/prometheus/podmonitor/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/podmonitor/path` | string | Computed |
| **[cluster]** `/prometheus/podmonitor/prometheusInstance` | string | Computed |
| **[cluster]** `/prometheus/podmonitor/scrapeTimeout` | string | Computed |
| **[cluster]** `/prometheus/servicemonitor/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/servicemonitor/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/servicemonitor/endpointAdditionalProperties` | empty mapping | Computed |
| **[cluster]** `/prometheus/servicemonitor/honorLabels` | boolean | Computed |
| **[cluster]** `/prometheus/servicemonitor/interval` | string | Computed |
| **[cluster]** `/prometheus/servicemonitor/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/servicemonitor/path` | string | Computed |
| **[cluster]** `/prometheus/servicemonitor/prometheusInstance` | string | Computed |
| **[cluster]** `/prometheus/servicemonitor/scrapeTimeout` | string | Computed |
| **[cluster]** `/prometheus/servicemonitor/targetPort` | string | Computed |
| **[cluster]** `/replicaCount` | integer | Computed |
| **[cluster]** `/resources` | empty mapping | Computed |
| **[cluster]** `/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/startupapicheck/affinity` | empty mapping | Computed |
| **[cluster]** `/startupapicheck/backoffLimit` | integer | Computed |
| **[cluster]** `/startupapicheck/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/startupapicheck/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/startupapicheck/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/startupapicheck/enableServiceLinks` | boolean | Computed |
| **[cluster]** `/startupapicheck/enabled` | boolean | Computed |
| **[cluster]** `/startupapicheck/extraArgs/[]` | string | Computed |
| **[cluster]** `/startupapicheck/extraEnv` | empty list | Computed |
| **[cluster]** `/startupapicheck/image/name` | string | Computed |
| **[cluster]** `/startupapicheck/image/pullPolicy` | string | Computed |
| **[cluster]** `/startupapicheck/image/repository` | string | Computed |
| **[cluster]** `/startupapicheck/jobAnnotations/helm.sh~1hook` | string | Computed |
| **[cluster]** `/startupapicheck/jobAnnotations/helm.sh~1hook-delete-policy` | string | Computed |
| **[cluster]** `/startupapicheck/jobAnnotations/helm.sh~1hook-weight` | string | Computed |
| **[cluster]** `/startupapicheck/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/startupapicheck/podLabels` | empty mapping | Computed |
| **[cluster]** `/startupapicheck/rbac/annotations/helm.sh~1hook` | string | Computed |
| **[cluster]** `/startupapicheck/rbac/annotations/helm.sh~1hook-delete-policy` | string | Computed |
| **[cluster]** `/startupapicheck/rbac/annotations/helm.sh~1hook-weight` | string | Computed |
| **[cluster]** `/startupapicheck/resources` | empty mapping | Computed |
| **[cluster]** `/startupapicheck/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/startupapicheck/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/startupapicheck/serviceAccount/annotations/helm.sh~1hook` | string | Computed |
| **[cluster]** `/startupapicheck/serviceAccount/annotations/helm.sh~1hook-delete-policy` | string | Computed |
| **[cluster]** `/startupapicheck/serviceAccount/annotations/helm.sh~1hook-weight` | string | Computed |
| **[cluster]** `/startupapicheck/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/startupapicheck/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/startupapicheck/timeout` | string | Computed |
| **[cluster]** `/startupapicheck/tolerations` | empty list | Computed |
| **[cluster]** `/startupapicheck/volumeMounts` | empty list | Computed |
| **[cluster]** `/startupapicheck/volumes` | empty list | Computed |
| **[cluster]** `/strategy` | empty mapping | Computed |
| **[cluster]** `/tolerations` | empty list | Computed |
| **[cluster]** `/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/volumeMounts` | empty list | Computed |
| **[cluster]** `/volumes` | empty list | Computed |
| **[cluster]** `/webhook/affinity` | empty mapping | Computed |
| **[cluster]** `/webhook/apiserverClientCertSubjects` | string | Computed |
| **[cluster]** `/webhook/clientCAFile` | string | Computed |
| **[cluster]** `/webhook/config` | empty mapping | Computed |
| **[cluster]** `/webhook/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/webhook/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/webhook/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/webhook/enableClientVerification` | boolean | Computed |
| **[cluster]** `/webhook/enableServiceLinks` | boolean | Computed |
| **[cluster]** `/webhook/extraArgs` | empty list | Computed |
| **[cluster]** `/webhook/extraEnv` | empty list | Computed |
| **[cluster]** `/webhook/featureGates` | string | Computed |
| **[cluster]** `/webhook/hostNetwork` | boolean | Computed |
| **[cluster]** `/webhook/image/name` | string | Computed |
| **[cluster]** `/webhook/image/pullPolicy` | string | Computed |
| **[cluster]** `/webhook/image/repository` | string | Computed |
| **[cluster]** `/webhook/livenessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/webhook/livenessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/webhook/livenessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/webhook/livenessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/webhook/livenessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/webhook/mutatingWebhookConfiguration/namespaceSelector` | empty mapping | Computed |
| **[cluster]** `/webhook/networkPolicy/egress/[]/ports/[]/port` | integer | Computed |
| **[cluster]** `/webhook/networkPolicy/egress/[]/ports/[]/protocol` | string | Computed |
| **[cluster]** `/webhook/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/webhook/networkPolicy/ingress/[]/ports/[]/port` | string | Computed |
| **[cluster]** `/webhook/networkPolicy/ingress/[]/ports/[]/protocol` | string | Computed |
| **[cluster]** `/webhook/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/webhook/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/webhook/podLabels` | empty mapping | Computed |
| **[cluster]** `/webhook/readinessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/webhook/readinessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/webhook/readinessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/webhook/readinessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/webhook/readinessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/webhook/replicaCount` | integer | Computed |
| **[cluster]** `/webhook/resources` | empty mapping | Computed |
| **[cluster]** `/webhook/securePort` | integer | Computed |
| **[cluster]** `/webhook/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/webhook/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/webhook/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/webhook/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/webhook/serviceIPFamilies` | empty list | Computed |
| **[cluster]** `/webhook/serviceIPFamilyPolicy` | string | Computed |
| **[cluster]** `/webhook/serviceLabels` | empty mapping | Computed |
| **[cluster]** `/webhook/serviceType` | string | Computed |
| **[cluster]** `/webhook/strategy` | empty mapping | Computed |
| **[cluster]** `/webhook/timeoutSeconds` | integer | Computed |
| **[cluster]** `/webhook/tolerations` | empty list | Computed |
| **[cluster]** `/webhook/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/webhook/url` | empty mapping | Computed |
| **[cluster]** `/webhook/validatingWebhookConfiguration/namespaceSelector/matchExpressions/[]/key` | string | Computed |
| **[cluster]** `/webhook/validatingWebhookConfiguration/namespaceSelector/matchExpressions/[]/operator` | string | Computed |
| **[cluster]** `/webhook/validatingWebhookConfiguration/namespaceSelector/matchExpressions/[]/values/[]` | string | Computed |
| **[cluster]** `/webhook/volumeMounts` | empty list | Computed |
| **[cluster]** `/webhook/volumes` | empty list | Computed |

</details>

<details>
<summary>envoy-gateway-system/eg@1</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/certgen/job/affinity` | empty mapping | Computed |
| **[cluster]** `/certgen/job/annotations` | empty mapping | Computed |
| **[cluster]** `/certgen/job/args` | empty list | Computed |
| **[cluster]** `/certgen/job/nodeSelector` | empty mapping | Computed |
| **[cluster]** `/certgen/job/pod/annotations` | empty mapping | Computed |
| **[cluster]** `/certgen/job/pod/labels` | empty mapping | Computed |
| **[cluster]** `/certgen/job/resources` | empty mapping | Computed |
| **[cluster]** `/certgen/job/securityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/certgen/job/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/certgen/job/securityContext/privileged` | boolean | Computed |
| **[cluster]** `/certgen/job/securityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/certgen/job/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/certgen/job/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/certgen/job/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/certgen/job/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/certgen/job/tolerations` | empty list | Computed |
| **[cluster]** `/certgen/job/ttlSecondsAfterFinished` | integer | Computed |
| **[cluster]** `/certgen/rbac/annotations` | empty mapping | Computed |
| **[cluster]** `/certgen/rbac/labels` | empty mapping | Computed |
| **[cluster]** `/commonLabels` | empty mapping | Computed |
| **[cluster]** `/config/envoyGateway/extensionApis` | empty mapping | Computed |
| **[cluster]** `/config/envoyGateway/gateway/controllerName` | string | Computed |
| **[cluster]** `/config/envoyGateway/logging/level/default` | string | Computed |
| **[cluster]** `/config/envoyGateway/provider/type` | string | Computed |
| **[cluster]** `/crds/enabled` | boolean | Computed |
| **[cluster]** `/crds/gatewayAPI/safeUpgradePolicy/enabled` | boolean | Computed |
| **[cluster]** `/crds/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/crds/global/imageRegistry` | string | Computed |
| **[cluster]** `/crds/global/images/envoyGateway/image` | string | Computed |
| **[cluster]** `/crds/global/images/envoyGateway/pullPolicy` | string | Computed |
| **[cluster]** `/crds/global/images/envoyGateway/pullSecrets` | empty list | Computed |
| **[cluster]** `/crds/global/images/envoyProxy/image` | string | Computed |
| **[cluster]** `/crds/global/images/envoyProxy/pullPolicy` | string | Computed |
| **[cluster]** `/crds/global/images/envoyProxy/pullSecrets` | empty list | Computed |
| **[cluster]** `/crds/global/images/ratelimit/image` | string | Computed |
| **[cluster]** `/crds/global/images/ratelimit/pullPolicy` | string | Computed |
| **[cluster]** `/crds/global/images/ratelimit/pullSecrets` | empty list | Computed |
| **[cluster]** `/createNamespace` | boolean | Computed |
| **[cluster]** `/deployment/annotations` | empty mapping | Computed |
| **[cluster]** `/deployment/envoyGateway/extraEnv` | empty list | Computed |
| **[cluster]** `/deployment/envoyGateway/image/repository` | string | Computed |
| **[cluster]** `/deployment/envoyGateway/image/tag` | string | Computed |
| **[cluster]** `/deployment/envoyGateway/imagePullPolicy` | string | Computed |
| **[cluster]** `/deployment/envoyGateway/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/deployment/envoyGateway/resources/limits/memory` | string | Computed |
| **[cluster]** `/deployment/envoyGateway/resources/requests/cpu` | string | Computed |
| **[cluster]** `/deployment/envoyGateway/resources/requests/memory` | string | Computed |
| **[cluster]** `/deployment/envoyGateway/securityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/deployment/envoyGateway/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/deployment/envoyGateway/securityContext/privileged` | boolean | Computed |
| **[cluster]** `/deployment/envoyGateway/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/deployment/envoyGateway/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/deployment/envoyGateway/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/deployment/envoyGateway/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/deployment/pod/affinity` | empty mapping | Computed |
| **[cluster]** `/deployment/pod/annotations/prometheus.io~1port` | string | Computed |
| **[cluster]** `/deployment/pod/annotations/prometheus.io~1scrape` | string | Computed |
| **[cluster]** `/deployment/pod/extraVolumeMounts` | empty list | Computed |
| **[cluster]** `/deployment/pod/extraVolumes` | empty list | Computed |
| **[cluster]** `/deployment/pod/labels` | empty mapping | Computed |
| **[cluster]** `/deployment/pod/nodeSelector` | empty mapping | Computed |
| **[cluster]** `/deployment/pod/tolerations` | empty list | Computed |
| **[cluster]** `/deployment/pod/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/deployment/ports/[]/name` | string | Computed |
| **[cluster]** `/deployment/ports/[]/port` | integer | Computed |
| **[cluster]** `/deployment/ports/[]/targetPort` | integer | Computed |
| **[cluster]** `/deployment/replicas` | integer | Computed |
| **[cluster]** `/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/global/imageRegistry` | string | Computed |
| **[cluster]** `/global/images/envoyGateway/image` | string | Computed |
| **[cluster]** `/global/images/envoyGateway/pullPolicy` | string | Computed |
| **[cluster]** `/global/images/envoyGateway/pullSecrets` | empty list | Computed |
| **[cluster]** `/global/images/envoyProxy/image` | string | Computed |
| **[cluster]** `/global/images/envoyProxy/pullPolicy` | string | Computed |
| **[cluster]** `/global/images/envoyProxy/pullSecrets` | empty list | Computed |
| **[cluster]** `/global/images/ratelimit/image` | string | Computed |
| **[cluster]** `/global/images/ratelimit/pullPolicy` | string | Computed |
| **[cluster]** `/global/images/ratelimit/pullSecrets` | empty list | Computed |
| **[cluster]** `/hpa/behavior` | empty mapping | Computed |
| **[cluster]** `/hpa/enabled` | boolean | Computed |
| **[cluster]** `/hpa/maxReplicas` | integer | Computed |
| **[cluster]** `/hpa/metrics` | empty list | Computed |
| **[cluster]** `/hpa/minReplicas` | integer | Computed |
| **[cluster]** `/kubernetesClusterDomain` | string | Computed |
| **[cluster]** `/namespaceOverride` | string | Computed |
| **[cluster]** `/podDisruptionBudget/minAvailable` | integer | Computed |
| **[cluster]** `/service/annotations` | empty mapping | Computed |
| **[cluster]** `/service/trafficDistribution` | string | Computed |
| **[cluster]** `/service/type` | string | Computed |
| **[cluster]** `/topologyInjector/annotations` | empty mapping | Computed |
| **[cluster]** `/topologyInjector/enabled` | boolean | Computed |

</details>

<details>
<summary>hmlab-monitoring/hmlab-monitor@2</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/additionalPrometheusRulesMap` | empty mapping | Computed |
| **[cluster]** `/alertmanager/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/additionalArgs` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/additionalConfig` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/additionalConfigString` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/additionalPeers` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/affinity` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/alertmanagerConfigMatcherStrategy` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/alertmanagerConfigNamespaceSelector` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/alertmanagerConfigSelector` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/alertmanagerConfiguration` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/clusterAdvertiseAddress` | boolean | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/clusterGossipInterval` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/clusterLabel` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/clusterPeerName` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/clusterPeerTimeout` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/clusterPushpullInterval` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/clusterTLS` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/configMaps` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/containers` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/dnsPolicy` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/forceEnableClusterMode` | boolean | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/hostAliases` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/image/pullPolicy` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/image/registry` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/image/repository` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/image/sha` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/image/tag` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/initContainers` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/limits` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/listenLocal` | boolean | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/logFormat` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/logLevel` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/minReadySeconds` | integer | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/paused` | boolean | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/persistentVolumeClaimRetentionPolicy` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/podAntiAffinity` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/podAntiAffinityTopologyKey` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/podManagementPolicy` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/podMetadata` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/portName` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/priorityClassName` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/replicas` | integer | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/resources` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/retention` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/routePrefix` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/schedulerName` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/scheme` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/secrets` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/securityContext/fsGroup` | integer | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/storage` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/tolerations` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/updateStrategy` | empty mapping | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/useExistingSecret` | boolean | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/volumeMounts` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/volumes` | empty list | Computed |
| **[cluster]** `/alertmanager/alertmanagerSpec/web` | empty mapping | Computed |
| **[cluster]** `/alertmanager/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/apiVersion` | string | Computed |
| **[cluster]** `/alertmanager/config/global/resolve_timeout` | string | Computed |
| **[cluster]** `/alertmanager/config/inhibit_rules/[]/equal/[]` | string | Computed |
| **[cluster]** `/alertmanager/config/inhibit_rules/[]/source_matchers/[]` | string | Computed |
| **[cluster]** `/alertmanager/config/inhibit_rules/[]/target_matchers/[]` | string | Computed |
| **[cluster]** `/alertmanager/config/receivers/[]/name` | string | Computed |
| **[cluster]** `/alertmanager/config/route/group_by/[]` | string | Computed |
| **[cluster]** `/alertmanager/config/route/group_interval` | string | Computed |
| **[cluster]** `/alertmanager/config/route/group_wait` | string | Computed |
| **[cluster]** `/alertmanager/config/route/receiver` | string | Computed |
| **[cluster]** `/alertmanager/config/route/repeat_interval` | string | Computed |
| **[cluster]** `/alertmanager/config/route/routes/[]/matchers/[]` | string | Computed |
| **[cluster]** `/alertmanager/config/route/routes/[]/receiver` | string | Computed |
| **[cluster]** `/alertmanager/config/templates/[]` | string | Computed |
| **[cluster]** `/alertmanager/enableFeatures` | empty list | Computed |
| **[cluster]** `/alertmanager/enabled` | boolean | boolean |
| **[cluster]** `/alertmanager/extraSecret/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/extraSecret/data` | empty mapping | Computed |
| **[cluster]** `/alertmanager/forceDeployDashboards` | boolean | Computed |
| **[cluster]** `/alertmanager/ingress/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/ingress/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/ingress/hosts` | empty list | Computed |
| **[cluster]** `/alertmanager/ingress/ingressClassName` | string | Computed |
| **[cluster]** `/alertmanager/ingress/labels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/ingress/paths` | empty list | Computed |
| **[cluster]** `/alertmanager/ingress/tls` | empty list | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/hostDomain` | string | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/hostPrefix` | string | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/ingressClassName` | string | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/labels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/paths` | empty list | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/tlsSecretName` | string | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/tlsSecretPerReplica/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/ingressPerReplica/tlsSecretPerReplica/prefix` | string | Computed |
| **[cluster]** `/alertmanager/namespaceOverride` | string | Computed |
| **[cluster]** `/alertmanager/networkPolicy/additionalIngress` | empty list | Computed |
| **[cluster]** `/alertmanager/networkPolicy/egress/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/networkPolicy/egress/rules` | empty list | Computed |
| **[cluster]** `/alertmanager/networkPolicy/enableClusterRules` | boolean | Computed |
| **[cluster]** `/alertmanager/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/networkPolicy/gateway/namespace` | string | Computed |
| **[cluster]** `/alertmanager/networkPolicy/gateway/podLabels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/networkPolicy/monitoringRules/configReloader` | boolean | Computed |
| **[cluster]** `/alertmanager/networkPolicy/monitoringRules/prometheus` | boolean | Computed |
| **[cluster]** `/alertmanager/networkPolicy/policyTypes/[]` | string | Computed |
| **[cluster]** `/alertmanager/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/podDisruptionBudget/minAvailable` | integer | Computed |
| **[cluster]** `/alertmanager/podDisruptionBudget/unhealthyPodEvictionPolicy` | string | Computed |
| **[cluster]** `/alertmanager/route/main/additionalRules` | empty list | Computed |
| **[cluster]** `/alertmanager/route/main/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/route/main/apiVersion` | string | Computed |
| **[cluster]** `/alertmanager/route/main/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/route/main/filters` | empty list | Computed |
| **[cluster]** `/alertmanager/route/main/hostnames` | empty list | Computed |
| **[cluster]** `/alertmanager/route/main/httpsRedirect` | boolean | Computed |
| **[cluster]** `/alertmanager/route/main/kind` | string | Computed |
| **[cluster]** `/alertmanager/route/main/labels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/route/main/matches/[]/path/type` | string | Computed |
| **[cluster]** `/alertmanager/route/main/matches/[]/path/value` | string | Computed |
| **[cluster]** `/alertmanager/route/main/parentRefs` | empty list | Computed |
| **[cluster]** `/alertmanager/route/main/sessionPersistence` | empty mapping | Computed |
| **[cluster]** `/alertmanager/route/main/timeouts` | empty mapping | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/additionalRules` | empty list | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/apiVersion` | string | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/filters` | empty list | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/hostDomain` | string | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/hostPrefix` | string | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/httpsRedirect` | boolean | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/kind` | string | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/labels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/matches/[]/path/type` | string | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/matches/[]/path/value` | string | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/parentRefs` | empty list | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/sessionPersistence` | empty mapping | Computed |
| **[cluster]** `/alertmanager/routePerReplica/main/timeouts` | empty mapping | Computed |
| **[cluster]** `/alertmanager/secret/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/service/additionalPorts` | empty list | Computed |
| **[cluster]** `/alertmanager/service/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/service/clusterIP` | string | Computed |
| **[cluster]** `/alertmanager/service/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/service/externalIPs` | empty list | Computed |
| **[cluster]** `/alertmanager/service/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/alertmanager/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/alertmanager/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/alertmanager/service/labels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/service/loadBalancerIP` | string | Computed |
| **[cluster]** `/alertmanager/service/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/alertmanager/service/nodePort` | integer | Computed |
| **[cluster]** `/alertmanager/service/port` | integer | Computed |
| **[cluster]** `/alertmanager/service/sessionAffinity` | string | Computed |
| **[cluster]** `/alertmanager/service/sessionAffinityConfig/clientIP/timeoutSeconds` | integer | Computed |
| **[cluster]** `/alertmanager/service/targetPort` | integer | Computed |
| **[cluster]** `/alertmanager/service/type` | string | Computed |
| **[cluster]** `/alertmanager/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/alertmanager/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/alertmanager/serviceAccount/name` | string | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/additionalEndpoints` | empty list | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/enableHttp2` | boolean | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/scheme` | string | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/selfMonitor` | boolean | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/alertmanager/serviceMonitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/annotations` | empty mapping | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/nodePort` | integer | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/port` | integer | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/targetPort` | integer | Computed |
| **[cluster]** `/alertmanager/servicePerReplica/type` | string | Computed |
| **[cluster]** `/alertmanager/stringConfig` | string | Computed |
| **[cluster]** `/alertmanager/templateFiles` | empty mapping | Computed |
| **[cluster]** `/alertmanager/tplConfig` | boolean | Computed |
| **[cluster]** `/alertmanager/verticalPodAutoscaler/controlledResources` | empty list | Computed |
| **[cluster]** `/alertmanager/verticalPodAutoscaler/enabled` | boolean | Computed |
| **[cluster]** `/alertmanager/verticalPodAutoscaler/maxAllowed` | empty mapping | Computed |
| **[cluster]** `/alertmanager/verticalPodAutoscaler/minAllowed` | empty mapping | Computed |
| **[cluster]** `/alertmanager/verticalPodAutoscaler/updatePolicy/updateMode` | string | Computed |
| **[cluster]** `/cleanPrometheusOperatorObjectNames` | boolean | Computed |
| **[cluster]** `/commonLabels` | empty mapping | Computed |
| **[cluster]** `/coreDns/enabled` | boolean | Computed |
| **[cluster]** `/coreDns/service/enabled` | boolean | Computed |
| **[cluster]** `/coreDns/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/coreDns/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/coreDns/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/coreDns/service/port` | integer | Computed |
| **[cluster]** `/coreDns/service/targetPort` | integer | Computed |
| **[cluster]** `/coreDns/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/coreDns/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/coreDns/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/jobLabel` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/coreDns/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/coreDns/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/coreDns/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/coreDns/serviceMonitor/port` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/coreDns/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/coreDns/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/coreDns/serviceMonitor/selector` | empty mapping | Computed |
| **[cluster]** `/coreDns/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/coreDns/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/crds/enabled` | boolean | Computed |
| **[cluster]** `/crds/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/crds/global/imageRegistry` | string | Computed |
| **[cluster]** `/crds/global/rbac/create` | boolean | Computed |
| **[cluster]** `/crds/global/rbac/createAggregateClusterRoles` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/affinity` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/annotations` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/crds/upgradeJob/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/enabled` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/env` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/extraVolumeMounts` | empty list | Computed |
| **[cluster]** `/crds/upgradeJob/extraVolumes` | empty list | Computed |
| **[cluster]** `/crds/upgradeJob/forceConflicts` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/image/busybox/pullPolicy` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/busybox/registry` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/busybox/repository` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/busybox/sha` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/busybox/tag` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/kubectl/pullPolicy` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/kubectl/registry` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/kubectl/repository` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/kubectl/sha` | string | Computed |
| **[cluster]** `/crds/upgradeJob/image/kubectl/tag` | string | Computed |
| **[cluster]** `/crds/upgradeJob/labels` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/crds/upgradeJob/podAnnotations` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/podLabels` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/podSecurityContext/fsGroup` | integer | Computed |
| **[cluster]** `/crds/upgradeJob/podSecurityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/crds/upgradeJob/podSecurityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/podSecurityContext/runAsUser` | integer | Computed |
| **[cluster]** `/crds/upgradeJob/podSecurityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/crds/upgradeJob/resources` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/crds/upgradeJob/serviceAccount/labels` | empty mapping | Computed |
| **[cluster]** `/crds/upgradeJob/serviceAccount/name` | string | Computed |
| **[cluster]** `/crds/upgradeJob/tolerations` | empty list | Computed |
| **[cluster]** `/crds/upgradeJob/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/customRules` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalAggregationLabels` | empty list | Computed |
| **[cluster]** `/defaultRules/additionalRuleAnnotations` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/alertmanager` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/configReloaders` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/etcd` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/general` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/k8sContainerCpuUsageSecondsTotal` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/k8sContainerMemoryCache` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/k8sContainerMemoryRss` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/k8sContainerMemorySwap` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/k8sContainerResource` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/k8sPodOwner` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeApiserverAvailability` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeApiserverBurnrate` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeApiserverHistogram` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeApiserverSlos` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeControllerManager` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubePrometheusGeneral` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubePrometheusNodeRecording` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeProxy` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeSchedulerAlerting` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeSchedulerRecording` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubeStateMetrics` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubelet` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubernetesApps` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubernetesResources` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubernetesStorage` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/kubernetesSystem` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/network` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/node` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/nodeExporterAlerting` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/nodeExporterRecording` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/prometheus` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupAnnotations/prometheusOperator` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/alertmanager` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/configReloaders` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/etcd` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/general` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/k8sContainerCpuUsageSecondsTotal` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/k8sContainerMemoryCache` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/k8sContainerMemoryRss` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/k8sContainerMemorySwap` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/k8sContainerResource` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/k8sPodOwner` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeApiserverAvailability` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeApiserverBurnrate` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeApiserverHistogram` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeApiserverSlos` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeControllerManager` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubePrometheusGeneral` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubePrometheusNodeRecording` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeProxy` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeSchedulerAlerting` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeSchedulerRecording` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubeStateMetrics` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubelet` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubernetesApps` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubernetesResources` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubernetesStorage` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/kubernetesSystem` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/network` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/node` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/nodeExporterAlerting` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/nodeExporterRecording` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/prometheus` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleGroupLabels/prometheusOperator` | empty mapping | Computed |
| **[cluster]** `/defaultRules/additionalRuleLabels` | empty mapping | Computed |
| **[cluster]** `/defaultRules/annotations` | empty mapping | Computed |
| **[cluster]** `/defaultRules/appNamespacesOperator` | string | Computed |
| **[cluster]** `/defaultRules/appNamespacesTarget` | string | Computed |
| **[cluster]** `/defaultRules/create` | boolean | Computed |
| **[cluster]** `/defaultRules/disabled` | empty mapping | Computed |
| **[cluster]** `/defaultRules/keepFiringFor` | string | Computed |
| **[cluster]** `/defaultRules/kubeletClientCertificateExpiration/critical` | integer | Computed |
| **[cluster]** `/defaultRules/kubeletClientCertificateExpiration/warning` | integer | Computed |
| **[cluster]** `/defaultRules/kubeletServerCertificateExpiration/critical` | integer | Computed |
| **[cluster]** `/defaultRules/kubeletServerCertificateExpiration/warning` | integer | Computed |
| **[cluster]** `/defaultRules/labels` | empty mapping | Computed |
| **[cluster]** `/defaultRules/node/fsSelector` | string | Computed |
| **[cluster]** `/defaultRules/rules/alertmanager` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/configReloaders` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/etcd` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/general` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/k8sContainerCpuUsageSecondsTotal` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/k8sContainerMemoryCache` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/k8sContainerMemoryRss` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/k8sContainerMemorySwap` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/k8sContainerMemoryWorkingSetBytes` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/k8sContainerResource` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/k8sPodOwner` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeApiserverAvailability` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeApiserverBurnrate` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeApiserverHistogram` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeApiserverSlos` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeControllerManager` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubePrometheusGeneral` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubePrometheusNodeRecording` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeProxy` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeSchedulerAlerting` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeSchedulerRecording` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubeStateMetrics` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubelet` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubernetesApps` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubernetesResources` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubernetesStorage` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/kubernetesSystem` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/network` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/node` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/nodeExporterAlerting` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/nodeExporterRecording` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/prometheus` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/prometheusOperator` | boolean | Computed |
| **[cluster]** `/defaultRules/rules/windows` | boolean | Computed |
| **[cluster]** `/defaultRules/runbookUrl` | string | Computed |
| **[cluster]** `/fullnameOverride` | string | Computed |
| **[cluster]** `/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/global/imageRegistry` | string | Computed |
| **[cluster]** `/global/rbac/create` | boolean | Computed |
| **[cluster]** `/global/rbac/createAggregateClusterRoles` | boolean | Computed |
| **[cluster]** `/grafana/additionalDataSources` | empty list | Computed |
| **[cluster]** `/grafana/additionalDataSourcesString` | string | Computed |
| **[cluster]** `/grafana/admin/existingSecret` | string | Computed |
| **[cluster]** `/grafana/admin/passwordKey` | string | Computed |
| **[cluster]** `/grafana/admin/userKey` | string | Computed |
| **[cluster]** `/grafana/adminUser` | string | Computed |
| **[cluster]** `/grafana/affinity` | empty mapping | Computed |
| **[cluster]** `/grafana/alerting` | empty mapping | Computed |
| **[cluster]** `/grafana/assertNoLeakedSecrets` | boolean | Computed |
| **[cluster]** `/grafana/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/grafana/autoscaling/behavior` | empty mapping | Computed |
| **[cluster]** `/grafana/autoscaling/enabled` | boolean | Computed |
| **[cluster]** `/grafana/autoscaling/maxReplicas` | integer | Computed |
| **[cluster]** `/grafana/autoscaling/minReplicas` | integer | Computed |
| **[cluster]** `/grafana/autoscaling/targetCPU` | string | Computed |
| **[cluster]** `/grafana/autoscaling/targetMemory` | string | Computed |
| **[cluster]** `/grafana/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/grafana/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/grafana/containerSecurityContext/privileged` | boolean | Computed |
| **[cluster]** `/grafana/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/grafana/containerSecurityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/createConfigmap` | boolean | Computed |
| **[cluster]** `/grafana/dashboardProviders` | empty mapping | Computed |
| **[cluster]** `/grafana/dashboards` | empty mapping | Computed |
| **[cluster]** `/grafana/dashboardsConfigMaps` | empty mapping | Computed |
| **[cluster]** `/grafana/datasources` | empty mapping | Computed |
| **[cluster]** `/grafana/defaultCurlOptions` | string | Computed |
| **[cluster]** `/grafana/defaultDashboardsEditable` | boolean | Computed |
| **[cluster]** `/grafana/defaultDashboardsEnabled` | boolean | boolean |
| **[cluster]** `/grafana/defaultDashboardsInterval` | string | Computed |
| **[cluster]** `/grafana/defaultDashboardsTimezone` | string | Computed |
| **[cluster]** `/grafana/defaultShellOptions` | string | Computed |
| **[cluster]** `/grafana/deleteDatasources` | empty list | Computed |
| **[cluster]** `/grafana/deploymentStrategy/type` | string | Computed |
| **[cluster]** `/grafana/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/grafana/downloadDashboards/env` | empty mapping | Computed |
| **[cluster]** `/grafana/downloadDashboards/envFromSecret` | string | Computed |
| **[cluster]** `/grafana/downloadDashboards/envValueFrom` | empty mapping | Computed |
| **[cluster]** `/grafana/downloadDashboards/resources` | empty mapping | Computed |
| **[cluster]** `/grafana/downloadDashboards/securityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/grafana/downloadDashboards/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/grafana/downloadDashboards/securityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/grafana/downloadDashboards/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/downloadDashboardsImage/pullPolicy` | string | Computed |
| **[cluster]** `/grafana/downloadDashboardsImage/registry` | string | Computed |
| **[cluster]** `/grafana/downloadDashboardsImage/repository` | string | Computed |
| **[cluster]** `/grafana/downloadDashboardsImage/sha` | string | Computed |
| **[cluster]** `/grafana/downloadDashboardsImage/tag` | string | Computed |
| **[cluster]** `/grafana/enableKubeBackwardCompatibility` | boolean | Computed |
| **[cluster]** `/grafana/enableServiceLinks` | boolean | Computed |
| **[cluster]** `/grafana/enabled` | boolean | Computed |
| **[cluster]** `/grafana/env` | empty mapping | Computed |
| **[cluster]** `/grafana/envFromConfigMaps` | empty list | Computed |
| **[cluster]** `/grafana/envFromSecret` | string | Computed |
| **[cluster]** `/grafana/envFromSecrets` | empty list | Computed |
| **[cluster]** `/grafana/envRenderSecret` | empty mapping | Computed |
| **[cluster]** `/grafana/envValueFrom` | empty mapping | Computed |
| **[cluster]** `/grafana/extraConfigmapMounts` | empty list | Computed |
| **[cluster]** `/grafana/extraContainerVolumes` | empty list | Computed |
| **[cluster]** `/grafana/extraContainers` | string | Computed |
| **[cluster]** `/grafana/extraEmptyDirMounts` | empty list | Computed |
| **[cluster]** `/grafana/extraExposePorts` | empty list | Computed |
| **[cluster]** `/grafana/extraInitContainers` | empty list | Computed |
| **[cluster]** `/grafana/extraLabels` | empty mapping | Computed |
| **[cluster]** `/grafana/extraObjects` | empty list | Computed |
| **[cluster]** `/grafana/extraSecretMounts` | empty list | Computed |
| **[cluster]** `/grafana/extraVolumeMounts` | empty list | Computed |
| **[cluster]** `/grafana/extraVolumes` | empty list | Computed |
| **[cluster]** `/grafana/forceDeployDashboards` | boolean | Computed |
| **[cluster]** `/grafana/forceDeployDatasources` | boolean | Computed |
| **[cluster]** `/grafana/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/grafana/global/imageRegistry` | string | Computed |
| **[cluster]** `/grafana/global/rbac/create` | boolean | Computed |
| **[cluster]** `/grafana/global/rbac/createAggregateClusterRoles` | boolean | Computed |
| **[cluster]** `/grafana/goMemLimit/enabled` | boolean | Computed |
| **[cluster]** `/grafana/goMemLimit/factor` | number | Computed |
| **[cluster]** `/grafana/gossipPortName` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/analytics/check_for_updates` | boolean | Computed |
| **[cluster]** `/grafana/grafana.ini/auth.anonymous/enabled` | boolean | boolean |
| **[cluster]** `/grafana/grafana.ini/log/mode` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/paths/data` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/paths/logs` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/paths/plugins` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/paths/provisioning` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/plugins/preinstall_auto_update` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/server/domain` | string | Computed |
| **[cluster]** `/grafana/grafana.ini/unified_storage/index_path` | string | Computed |
| **[cluster]** `/grafana/headlessService` | boolean | Computed |
| **[cluster]** `/grafana/hostAliases` | empty list | Computed |
| **[cluster]** `/grafana/image/pullPolicy` | string | Computed |
| **[cluster]** `/grafana/image/pullSecrets` | empty list | Computed |
| **[cluster]** `/grafana/image/registry` | string | Computed |
| **[cluster]** `/grafana/image/repository` | string | Computed |
| **[cluster]** `/grafana/image/sha` | string | Computed |
| **[cluster]** `/grafana/image/tag` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/affinity` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/autoscaling/behavior` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/autoscaling/enabled` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/autoscaling/maxReplicas` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/autoscaling/minReplicas` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/autoscaling/targetCPU` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/autoscaling/targetMemory` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/containerSecurityContext/privileged` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/containerSecurityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/containerSecurityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/deploymentStrategy` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/enabled` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/env/HTTP_HOST` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/env/XDG_CACHE_HOME` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/env/XDG_CONFIG_HOME` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/envValueFrom` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/existingSecret` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/extraConfigmapMounts` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/extraSecretMounts` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/extraVolumeMounts` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/extraVolumes` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/grafanaProtocol` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/grafanaSubPath` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/healthcheckPath` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/hostAliases` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/image/pullPolicy` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/image/pullSecrets` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/image/registry` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/image/repository` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/image/sha` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/image/tag` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/networkPolicy/extraIngressSelectors` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/networkPolicy/limitEgress` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/networkPolicy/limitIngress` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/nodeSelector` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/podAnnotations` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/podPortName` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/priorityClassName` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/readinessProbe` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/renderingCallbackURL` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/replicas` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/resources` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/revisionHistoryLimit` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/serverURL` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/service/appProtocol` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/service/enabled` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/service/port` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/service/portName` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/service/targetPort` | integer | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceAccountName` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceMonitor/labels` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceMonitor/path` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceMonitor/scheme` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/grafana/imageRenderer/serviceMonitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/grafana/imageRenderer/token` | string | Computed |
| **[cluster]** `/grafana/imageRenderer/tolerations` | empty list | Computed |
| **[cluster]** `/grafana/ingress/annotations` | empty mapping | Computed |
| **[cluster]** `/grafana/ingress/enabled` | boolean | Computed |
| **[cluster]** `/grafana/ingress/extraPaths` | empty list | Computed |
| **[cluster]** `/grafana/ingress/hosts` | empty list | Computed |
| **[cluster]** `/grafana/ingress/labels` | empty mapping | Computed |
| **[cluster]** `/grafana/ingress/path` | string | Computed |
| **[cluster]** `/grafana/ingress/pathType` | string | Computed |
| **[cluster]** `/grafana/ingress/tls` | empty list | Computed |
| **[cluster]** `/grafana/initChownData/enabled` | boolean | Computed |
| **[cluster]** `/grafana/initChownData/image/pullPolicy` | string | Computed |
| **[cluster]** `/grafana/initChownData/image/registry` | string | Computed |
| **[cluster]** `/grafana/initChownData/image/repository` | string | Computed |
| **[cluster]** `/grafana/initChownData/image/sha` | string | Computed |
| **[cluster]** `/grafana/initChownData/image/tag` | string | Computed |
| **[cluster]** `/grafana/initChownData/resources` | empty mapping | Computed |
| **[cluster]** `/grafana/initChownData/securityContext/capabilities/add/[]` | string | Computed |
| **[cluster]** `/grafana/initChownData/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/grafana/initChownData/securityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/grafana/initChownData/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/grafana/initChownData/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/grafana/initChownData/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/ldap/config` | string | Computed |
| **[cluster]** `/grafana/ldap/enabled` | boolean | Computed |
| **[cluster]** `/grafana/ldap/existingSecret` | string | Computed |
| **[cluster]** `/grafana/lifecycleHooks` | empty mapping | Computed |
| **[cluster]** `/grafana/listenerSet/main/annotations` | empty mapping | Computed |
| **[cluster]** `/grafana/listenerSet/main/apiVersion` | string | Computed |
| **[cluster]** `/grafana/listenerSet/main/enabled` | boolean | Computed |
| **[cluster]** `/grafana/listenerSet/main/labels` | empty mapping | Computed |
| **[cluster]** `/grafana/listenerSet/main/listeners` | empty list | Computed |
| **[cluster]** `/grafana/listenerSet/main/parentRef` | empty mapping | Computed |
| **[cluster]** `/grafana/livenessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/grafana/livenessProbe/httpGet/path` | string | Computed |
| **[cluster]** `/grafana/livenessProbe/httpGet/port` | string | Computed |
| **[cluster]** `/grafana/livenessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/grafana/livenessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/grafana/namespaceOverride` | string | Computed |
| **[cluster]** `/grafana/networkPolicy/allowExternal` | boolean | Computed |
| **[cluster]** `/grafana/networkPolicy/egress/blockDNSResolution` | boolean | Computed |
| **[cluster]** `/grafana/networkPolicy/egress/enabled` | boolean | Computed |
| **[cluster]** `/grafana/networkPolicy/egress/ports` | empty list | Computed |
| **[cluster]** `/grafana/networkPolicy/egress/to` | empty list | Computed |
| **[cluster]** `/grafana/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/grafana/networkPolicy/explicitIpBlocks` | empty list | Computed |
| **[cluster]** `/grafana/networkPolicy/explicitNamespacesSelector` | empty mapping | Computed |
| **[cluster]** `/grafana/networkPolicy/ingress` | boolean | Computed |
| **[cluster]** `/grafana/nodeSelector` | empty mapping | Computed |
| **[cluster]** `/grafana/notifiers` | empty mapping | Computed |
| **[cluster]** `/grafana/operator/annotations` | empty mapping | Computed |
| **[cluster]** `/grafana/operator/dashboardsConfigMapRefEnabled` | boolean | Computed |
| **[cluster]** `/grafana/operator/datasourcesEnabled` | boolean | Computed |
| **[cluster]** `/grafana/operator/folder` | string | Computed |
| **[cluster]** `/grafana/operator/matchLabels` | empty mapping | Computed |
| **[cluster]** `/grafana/operator/resyncPeriod` | string | Computed |
| **[cluster]** `/grafana/persistence/accessModes/[]` | string | Computed |
| **[cluster]** `/grafana/persistence/disableWarning` | boolean | Computed |
| **[cluster]** `/grafana/persistence/enabled` | boolean | Computed |
| **[cluster]** `/grafana/persistence/extraPvcLabels` | empty mapping | Computed |
| **[cluster]** `/grafana/persistence/finalizers/[]` | string | Computed |
| **[cluster]** `/grafana/persistence/inMemory/enabled` | boolean | Computed |
| **[cluster]** `/grafana/persistence/lookupVolumeName` | boolean | Computed |
| **[cluster]** `/grafana/persistence/persistentVolumeClaimRetentionPolicy` | empty mapping | Computed |
| **[cluster]** `/grafana/persistence/size` | string | Computed |
| **[cluster]** `/grafana/persistence/type` | string | Computed |
| **[cluster]** `/grafana/persistence/volumeName` | string | Computed |
| **[cluster]** `/grafana/plugins` | empty list | Computed |
| **[cluster]** `/grafana/podDisruptionBudget` | empty mapping | Computed |
| **[cluster]** `/grafana/podManagementPolicy` | string | Computed |
| **[cluster]** `/grafana/podPortName` | string | Computed |
| **[cluster]** `/grafana/prune` | boolean | Computed |
| **[cluster]** `/grafana/rbac/create` | boolean | Computed |
| **[cluster]** `/grafana/rbac/extraClusterRoleRules` | empty list | Computed |
| **[cluster]** `/grafana/rbac/extraRoleRules` | empty list | Computed |
| **[cluster]** `/grafana/rbac/namespaced` | boolean | boolean |
| **[cluster]** `/grafana/rbac/namespaces` | empty list | Computed |
| **[cluster]** `/grafana/rbac/pspEnabled` | boolean | Computed |
| **[cluster]** `/grafana/rbac/pspUseAppArmor` | boolean | Computed |
| **[cluster]** `/grafana/rbac/useExistingRole` | string | string |
| **[cluster]** `/grafana/readinessProbe/httpGet/path` | string | Computed |
| **[cluster]** `/grafana/readinessProbe/httpGet/port` | string | Computed |
| **[cluster]** `/grafana/replicas` | integer | Computed |
| **[cluster]** `/grafana/resources` | empty mapping | Computed |
| **[cluster]** `/grafana/revisionHistoryLimit` | integer | Computed |
| **[cluster]** `/grafana/route/main/additionalRules` | empty list | Computed |
| **[cluster]** `/grafana/route/main/annotations` | empty mapping | Computed |
| **[cluster]** `/grafana/route/main/apiVersion` | string | Computed |
| **[cluster]** `/grafana/route/main/enabled` | boolean | Computed |
| **[cluster]** `/grafana/route/main/filters` | empty list | Computed |
| **[cluster]** `/grafana/route/main/hostnames` | empty list | Computed |
| **[cluster]** `/grafana/route/main/httpsRedirect` | boolean | Computed |
| **[cluster]** `/grafana/route/main/kind` | string | Computed |
| **[cluster]** `/grafana/route/main/labels` | empty mapping | Computed |
| **[cluster]** `/grafana/route/main/matches/[]/path/type` | string | Computed |
| **[cluster]** `/grafana/route/main/matches/[]/path/value` | string | Computed |
| **[cluster]** `/grafana/route/main/parentRefs` | empty list | Computed |
| **[cluster]** `/grafana/route/main/sessionPersistence` | empty mapping | Computed |
| **[cluster]** `/grafana/route/main/timeouts` | empty mapping | Computed |
| **[cluster]** `/grafana/securityContext/fsGroup` | integer | Computed |
| **[cluster]** `/grafana/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/grafana/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/grafana/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/grafana/service/annotations` | empty mapping | Computed |
| **[cluster]** `/grafana/service/appProtocol` | string | Computed |
| **[cluster]** `/grafana/service/enabled` | boolean | Computed |
| **[cluster]** `/grafana/service/ipFamilies` | empty list | Computed |
| **[cluster]** `/grafana/service/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/grafana/service/labels` | empty mapping | Computed |
| **[cluster]** `/grafana/service/loadBalancerClass` | string | Computed |
| **[cluster]** `/grafana/service/loadBalancerIP` | string | Computed |
| **[cluster]** `/grafana/service/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/grafana/service/port` | integer | Computed |
| **[cluster]** `/grafana/service/portName` | string | Computed |
| **[cluster]** `/grafana/service/sessionAffinity` | string | Computed |
| **[cluster]** `/grafana/service/targetPort` | integer | Computed |
| **[cluster]** `/grafana/service/trafficDistribution` | string | Computed |
| **[cluster]** `/grafana/service/type` | string | Computed |
| **[cluster]** `/grafana/serviceAccount/autoMount` | boolean | Computed |
| **[cluster]** `/grafana/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/grafana/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/grafana/serviceAccount/labels` | empty mapping | Computed |
| **[cluster]** `/grafana/serviceAccount/name` | string | Computed |
| **[cluster]** `/grafana/serviceAccount/nameTest` | string | Computed |
| **[cluster]** `/grafana/serviceMonitor/basicAuth` | empty mapping | Computed |
| **[cluster]** `/grafana/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/grafana/serviceMonitor/labels` | empty mapping | Computed |
| **[cluster]** `/grafana/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/grafana/serviceMonitor/path` | string | Computed |
| **[cluster]** `/grafana/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/grafana/serviceMonitor/scheme` | string | Computed |
| **[cluster]** `/grafana/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/grafana/serviceMonitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/grafana/shadowBundledPlugins` | boolean | Computed |
| **[cluster]** `/grafana/shareProcessNamespace` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/alerts/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/alerts/env` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/alerts/envValueFrom` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/alerts/extraMounts` | empty list | Computed |
| **[cluster]** `/grafana/sidecar/alerts/initAlerts` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/alerts/label` | string | Computed |
| **[cluster]** `/grafana/sidecar/alerts/labelValue` | string | Computed |
| **[cluster]** `/grafana/sidecar/alerts/reloadURL` | string | Computed |
| **[cluster]** `/grafana/sidecar/alerts/resource` | string | Computed |
| **[cluster]** `/grafana/sidecar/alerts/resourceName` | string | Computed |
| **[cluster]** `/grafana/sidecar/alerts/sizeLimit` | string | Computed |
| **[cluster]** `/grafana/sidecar/alerts/skipReload` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/alerts/watchMethod` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/SCProvider` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/annotations` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/enableNewTablePanelSyntax` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/enabled` | boolean | boolean |
| **[cluster]** `/grafana/sidecar/dashboards/env` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/envValueFrom` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/extraMounts` | empty list | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/folder` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/initDashboards` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/label` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/labelValue` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/multicluster/etcd/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/multicluster/global/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/allowUiUpdates` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/disableDelete` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/folder` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/folderUid` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/foldersFromFilesStructure` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/name` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/orgid` | integer | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/provider/type` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/reloadURL` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/resource` | string | string |
| **[cluster]** `/grafana/sidecar/dashboards/resourceName` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/searchNamespace` | string | string |
| **[cluster]** `/grafana/sidecar/dashboards/sizeLimit` | string | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/skipReload` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/dashboards/watchMethod` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/alertmanager/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/alertmanager/handleGrafanaManagedAlerts` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/alertmanager/implementation` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/alertmanager/name` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/alertmanager/uid` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/annotations` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/datasources/createPrometheusReplicasDatasources` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/defaultDatasourceEnabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/env` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/datasources/envValueFrom` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/datasources/exemplarTraceIdDestinations` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/datasources/extraMounts` | empty list | Computed |
| **[cluster]** `/grafana/sidecar/datasources/httpMethod` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/initDatasources` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/isDefaultDatasource` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/label` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/labelValue` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/name` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/prometheusServiceName` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/reloadURL` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/resource` | string | string |
| **[cluster]** `/grafana/sidecar/datasources/resourceName` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/searchNamespace` | string | string |
| **[cluster]** `/grafana/sidecar/datasources/sizeLimit` | string | Computed |
| **[cluster]** `/grafana/sidecar/datasources/skipReload` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/datasources/uid` | string | string |
| **[cluster]** `/grafana/sidecar/datasources/watchMethod` | string | Computed |
| **[cluster]** `/grafana/sidecar/enableUniqueFilenames` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/image/registry` | string | Computed |
| **[cluster]** `/grafana/sidecar/image/repository` | string | Computed |
| **[cluster]** `/grafana/sidecar/image/sha` | string | Computed |
| **[cluster]** `/grafana/sidecar/image/tag` | string | Computed |
| **[cluster]** `/grafana/sidecar/imagePullPolicy` | string | Computed |
| **[cluster]** `/grafana/sidecar/livenessProbe` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/env` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/extraMounts` | empty list | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/initNotifiers` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/label` | string | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/labelValue` | string | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/reloadURL` | string | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/resource` | string | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/resourceName` | string | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/sizeLimit` | string | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/skipReload` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/notifiers/watchMethod` | string | Computed |
| **[cluster]** `/grafana/sidecar/plugins/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/plugins/env` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/plugins/extraMounts` | empty list | Computed |
| **[cluster]** `/grafana/sidecar/plugins/initPlugins` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/plugins/label` | string | Computed |
| **[cluster]** `/grafana/sidecar/plugins/labelValue` | string | Computed |
| **[cluster]** `/grafana/sidecar/plugins/reloadURL` | string | Computed |
| **[cluster]** `/grafana/sidecar/plugins/resource` | string | Computed |
| **[cluster]** `/grafana/sidecar/plugins/resourceName` | string | Computed |
| **[cluster]** `/grafana/sidecar/plugins/sizeLimit` | string | Computed |
| **[cluster]** `/grafana/sidecar/plugins/skipReload` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/plugins/watchMethod` | string | Computed |
| **[cluster]** `/grafana/sidecar/readinessProbe` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/repositories/apiNamespace` | string | Computed |
| **[cluster]** `/grafana/sidecar/repositories/apiSkipTlsVerify` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/repositories/apiTimeout` | integer | Computed |
| **[cluster]** `/grafana/sidecar/repositories/apiURL` | string | Computed |
| **[cluster]** `/grafana/sidecar/repositories/enabled` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/repositories/env` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/repositories/envValueFrom` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/repositories/extraMounts` | empty list | Computed |
| **[cluster]** `/grafana/sidecar/repositories/healthPort` | integer | Computed |
| **[cluster]** `/grafana/sidecar/repositories/label` | string | Computed |
| **[cluster]** `/grafana/sidecar/repositories/labelValue` | string | Computed |
| **[cluster]** `/grafana/sidecar/repositories/resource` | string | Computed |
| **[cluster]** `/grafana/sidecar/repositories/resourceName` | string | Computed |
| **[cluster]** `/grafana/sidecar/repositories/sizeLimit` | string | Computed |
| **[cluster]** `/grafana/sidecar/repositories/watchMethod` | string | Computed |
| **[cluster]** `/grafana/sidecar/resources` | empty mapping | Computed |
| **[cluster]** `/grafana/sidecar/securityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/grafana/sidecar/securityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/grafana/sidecar/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/smtp/existingSecret` | string | Computed |
| **[cluster]** `/grafana/smtp/passwordKey` | string | Computed |
| **[cluster]** `/grafana/smtp/userKey` | string | Computed |
| **[cluster]** `/grafana/startupProbe` | empty mapping | Computed |
| **[cluster]** `/grafana/testFramework/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/grafana/testFramework/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/grafana/testFramework/containerSecurityContext/privileged` | boolean | Computed |
| **[cluster]** `/grafana/testFramework/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/grafana/testFramework/containerSecurityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/testFramework/enabled` | boolean | Computed |
| **[cluster]** `/grafana/testFramework/image/registry` | string | Computed |
| **[cluster]** `/grafana/testFramework/image/repository` | string | Computed |
| **[cluster]** `/grafana/testFramework/image/tag` | string | Computed |
| **[cluster]** `/grafana/testFramework/imagePullPolicy` | string | Computed |
| **[cluster]** `/grafana/testFramework/resources` | empty mapping | Computed |
| **[cluster]** `/grafana/testFramework/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/grafana/testFramework/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/grafana/testFramework/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/grafana/testFramework/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/grafana/tolerations` | empty list | Computed |
| **[cluster]** `/grafana/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/grafana/useStatefulSet` | boolean | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/controlledResources/cpu` | boolean | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/controlledResources/memory` | boolean | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/enabled` | boolean | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/maxAllowed/cpu` | string | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/maxAllowed/memory` | string | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/minAllowed/cpu` | string | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/minAllowed/memory` | string | Computed |
| **[cluster]** `/grafana/verticalPodAutoscaler/updateMode` | string | Computed |
| **[cluster]** `/kube-state-metrics/affinity` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/annotations` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/authFilter/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/autosharding/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/collectors/[]` | string | Computed |
| **[cluster]** `/kube-state-metrics/collectorsExclude/[]` | string | string |
| **[cluster]** `/kube-state-metrics/collectorsExtra` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/kube-state-metrics/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/containers` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/customLabels` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/customResourceState/config` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/customResourceState/create` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/customResourceState/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/customResourceState/key` | string | Computed |
| **[cluster]** `/kube-state-metrics/customResourceState/name` | string | Computed |
| **[cluster]** `/kube-state-metrics/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/dnsPolicy` | string | Computed |
| **[cluster]** `/kube-state-metrics/enableGzipEncoding` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/env` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/extraArgs` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/extraManifests` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/fullnameOverride` | string | Computed |
| **[cluster]** `/kube-state-metrics/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/global/imageRegistry` | string | Computed |
| **[cluster]** `/kube-state-metrics/global/rbac/create` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/global/rbac/createAggregateClusterRoles` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/hostNetwork` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/image/pullPolicy` | string | Computed |
| **[cluster]** `/kube-state-metrics/image/registry` | string | Computed |
| **[cluster]** `/kube-state-metrics/image/repository` | string | Computed |
| **[cluster]** `/kube-state-metrics/image/sha` | string | Computed |
| **[cluster]** `/kube-state-metrics/image/tag` | string | Computed |
| **[cluster]** `/kube-state-metrics/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/initContainers` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/extraArgs` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/ignoreProbePaths` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/image/pullPolicy` | string | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/image/registry` | string | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/image/repository` | string | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/image/sha` | string | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/image/tag` | string | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/port` | integer | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/proxyEndpointsPort` | integer | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/resources` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/telemetryProxyEndpointsPort` | integer | Computed |
| **[cluster]** `/kube-state-metrics/kubeRBACProxy/volumeMounts` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/kubeconfig/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/labels` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/livenessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/kube-state-metrics/livenessProbe/httpGet/httpHeaders` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/livenessProbe/httpGet/scheme` | string | Computed |
| **[cluster]** `/kube-state-metrics/livenessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/livenessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/livenessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/kube-state-metrics/livenessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/metricAllowlist` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/metricAnnotationsAllowList` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/metricDenylist` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/metricLabelsAllowlist` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/metricOptInList` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/nameOverride` | string | Computed |
| **[cluster]** `/kube-state-metrics/namespaceOverride` | string | Computed |
| **[cluster]** `/kube-state-metrics/namespaces` | string | Computed |
| **[cluster]** `/kube-state-metrics/namespacesDenylist` | string | Computed |
| **[cluster]** `/kube-state-metrics/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/kube-state-metrics/podAnnotations` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/podDisruptionBudget` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/podLabels` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/annotations` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/bearerTokenFile` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/bearerTokenSecret` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/enableHttp2` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/honorLabels` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/interval` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/proxyUrl` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/relabelings` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/scheme` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/scrapeTimeout` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/http/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/jobLabel` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/labelLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/bearerTokenFile` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/bearerTokenSecret` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/enableHttp2` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/honorLabels` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/interval` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/proxyUrl` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/relabelings` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/scheme` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/scrapeTimeout` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/metrics/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/namespace` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/namespaceSelector` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/podTargetLabels` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/selectorOverride` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/monitor/targetLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/annotations` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/enableHttp2` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/honorLabels` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/jobName` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/labelLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/proxyUrl` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/relabelings` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/sampleLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/scheme` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/scrapeInterval` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/scrapeTimeout` | string | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/staticConfigLabels` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/targetLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/prometheus/scrapeconfig/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/prometheusScrape` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/rbac/clusterRoleSelectors` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/rbac/create` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/rbac/customResourceState/createClusterRoleRules` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/rbac/extraRules` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/rbac/useClusterRole` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/readinessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/kube-state-metrics/readinessProbe/httpGet/httpHeaders` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/readinessProbe/httpGet/scheme` | string | Computed |
| **[cluster]** `/kube-state-metrics/readinessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/readinessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/readinessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/kube-state-metrics/readinessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/releaseLabel` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/releaseNamespace` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/replicas` | integer | Computed |
| **[cluster]** `/kube-state-metrics/resources` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/revisionHistoryLimit` | integer | Computed |
| **[cluster]** `/kube-state-metrics/securityContext/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/securityContext/fsGroup` | integer | Computed |
| **[cluster]** `/kube-state-metrics/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/kube-state-metrics/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/kube-state-metrics/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/kube-state-metrics/selectorOverride` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/selfMonitor/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/service/annotations` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/service/clusterIP` | string | Computed |
| **[cluster]** `/kube-state-metrics/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/kube-state-metrics/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/kube-state-metrics/service/loadBalancerIP` | string | Computed |
| **[cluster]** `/kube-state-metrics/service/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/service/nodePort` | integer | Computed |
| **[cluster]** `/kube-state-metrics/service/port` | integer | Computed |
| **[cluster]** `/kube-state-metrics/service/type` | string | Computed |
| **[cluster]** `/kube-state-metrics/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/serviceAccount/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/httpGet/httpHeaders` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/httpGet/scheme` | string | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/successThreshold` | integer | Computed |
| **[cluster]** `/kube-state-metrics/startupProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/kube-state-metrics/tolerations` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/trackUnscheduledPods` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/verticalPodAutoscaler/controlledResources` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/verticalPodAutoscaler/enabled` | boolean | Computed |
| **[cluster]** `/kube-state-metrics/verticalPodAutoscaler/maxAllowed` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/verticalPodAutoscaler/minAllowed` | empty mapping | Computed |
| **[cluster]** `/kube-state-metrics/volumeMounts` | empty list | Computed |
| **[cluster]** `/kube-state-metrics/volumes` | empty list | Computed |
| **[cluster]** `/kubeApiServer/enabled` | boolean | Computed |
| **[cluster]** `/kubeApiServer/jobNameOverride` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/jobLabel` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/metricRelabelings/[]/action` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/metricRelabelings/[]/regex` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/metricRelabelings/[]/sourceLabels/[]` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/selector/matchLabels/component` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/selector/matchLabels/provider` | string | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kubeApiServer/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/kubeApiServer/tlsConfig/ca/configMap/key` | string | Computed |
| **[cluster]** `/kubeApiServer/tlsConfig/ca/configMap/name` | string | Computed |
| **[cluster]** `/kubeApiServer/tlsConfig/insecureSkipVerify` | boolean | Computed |
| **[cluster]** `/kubeApiServer/tlsConfig/serverName` | string | Computed |
| **[cluster]** `/kubeControllerManager/enabled` | boolean | boolean |
| **[cluster]** `/kubeControllerManager/endpoints` | empty list | Computed |
| **[cluster]** `/kubeControllerManager/jobNameOverride` | string | Computed |
| **[cluster]** `/kubeControllerManager/service/enabled` | boolean | Computed |
| **[cluster]** `/kubeControllerManager/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/kubeControllerManager/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/kubeControllerManager/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/jobLabel` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/port` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/selector` | empty mapping | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/tlsConfig/ca/configMap/key` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/tlsConfig/ca/configMap/name` | string | Computed |
| **[cluster]** `/kubeControllerManager/serviceMonitor/tlsConfig/insecureSkipVerify` | boolean | Computed |
| **[cluster]** `/kubeDns/enabled` | boolean | Computed |
| **[cluster]** `/kubeDns/service/dnsmasq/port` | integer | Computed |
| **[cluster]** `/kubeDns/service/dnsmasq/targetPort` | integer | Computed |
| **[cluster]** `/kubeDns/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/kubeDns/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/kubeDns/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/kubeDns/service/skydns/port` | integer | Computed |
| **[cluster]** `/kubeDns/service/skydns/targetPort` | integer | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/dnsmasqMetricRelabelings` | empty list | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/dnsmasqRelabelings` | empty list | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/jobLabel` | string | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/selector` | empty mapping | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kubeDns/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/kubeEtcd/enabled` | boolean | boolean |
| **[cluster]** `/kubeEtcd/endpoints` | empty list | Computed |
| **[cluster]** `/kubeEtcd/service/enabled` | boolean | Computed |
| **[cluster]** `/kubeEtcd/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/kubeEtcd/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/kubeEtcd/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/kubeEtcd/service/port` | integer | Computed |
| **[cluster]** `/kubeEtcd/service/targetPort` | integer | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/jobLabel` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/port` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/scheme` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/selector` | empty mapping | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/kubeEtcd/serviceMonitor/tlsConfig/insecureSkipVerify` | boolean | Computed |
| **[cluster]** `/kubeProxy/enabled` | boolean | boolean |
| **[cluster]** `/kubeProxy/endpoints` | empty list | Computed |
| **[cluster]** `/kubeProxy/jobNameOverride` | string | Computed |
| **[cluster]** `/kubeProxy/service/enabled` | boolean | Computed |
| **[cluster]** `/kubeProxy/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/kubeProxy/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/kubeProxy/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/kubeProxy/service/port` | integer | Computed |
| **[cluster]** `/kubeProxy/service/targetPort` | integer | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/https` | boolean | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/jobLabel` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/port` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/selector` | empty mapping | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/tlsConfig/ca/configMap/key` | string | Computed |
| **[cluster]** `/kubeProxy/serviceMonitor/tlsConfig/ca/configMap/name` | string | Computed |
| **[cluster]** `/kubeScheduler/enabled` | boolean | boolean |
| **[cluster]** `/kubeScheduler/endpoints` | empty list | Computed |
| **[cluster]** `/kubeScheduler/jobNameOverride` | string | Computed |
| **[cluster]** `/kubeScheduler/service/enabled` | boolean | Computed |
| **[cluster]** `/kubeScheduler/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/kubeScheduler/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/kubeScheduler/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/jobLabel` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/port` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/resource/enabled` | boolean | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/resource/interval` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/resource/metricRelabelings` | empty list | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/resource/relabelings` | empty list | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/selector` | empty mapping | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/tlsConfig/ca/configMap/key` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/tlsConfig/ca/configMap/name` | string | Computed |
| **[cluster]** `/kubeScheduler/serviceMonitor/tlsConfig/insecureSkipVerify` | boolean | Computed |
| **[cluster]** `/kubeStateMetrics/enabled` | boolean | Computed |
| **[cluster]** `/kubeTargetVersionOverride` | string | Computed |
| **[cluster]** `/kubeVersionOverride` | string | Computed |
| **[cluster]** `/kubelet/enabled` | boolean | Computed |
| **[cluster]** `/kubelet/jobNameOverride` | string | Computed |
| **[cluster]** `/kubelet/namespace` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/kubelet/serviceMonitor/attachMetadata/node` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/authorization/credentials/key` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/authorization/credentials/name` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/authorization/type` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisor` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisorInterval` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisorMetricRelabelings/[]/action` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisorMetricRelabelings/[]/regex` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisorMetricRelabelings/[]/sourceLabels/[]` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisorRelabelings/[]/action` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisorRelabelings/[]/sourceLabels/[]` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/cAdvisorRelabelings/[]/targetLabel` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/honorLabels` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/honorTimestamps` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/https` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/kubelet` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/kubelet/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/kubelet/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/kubelet/serviceMonitor/metricRelabelings/[]/action` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/metricRelabelings/[]/regex` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/metricRelabelings/[]/sourceLabels/[]` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/probes` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/probesMetricRelabelings` | empty list | Computed |
| **[cluster]** `/kubelet/serviceMonitor/probesRelabelings/[]/action` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/probesRelabelings/[]/sourceLabels/[]` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/probesRelabelings/[]/targetLabel` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/relabelings/[]/action` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/relabelings/[]/sourceLabels/[]` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/relabelings/[]/targetLabel` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/resource` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/resourceInterval` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/resourcePath` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/resourceRelabelings/[]/action` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/resourceRelabelings/[]/sourceLabels/[]` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/resourceRelabelings/[]/targetLabel` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/kubelet/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/targetLabels` | empty list | Computed |
| **[cluster]** `/kubelet/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/kubelet/serviceMonitor/tlsConfig/ca/configMap/key` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/tlsConfig/ca/configMap/name` | string | Computed |
| **[cluster]** `/kubelet/serviceMonitor/tlsConfig/insecureSkipVerify` | boolean | Computed |
| **[cluster]** `/kubelet/serviceMonitor/trackTimestampsStaleness` | boolean | Computed |
| **[cluster]** `/kubernetesServiceMonitors/enabled` | boolean | Computed |
| **[cluster]** `/nameOverride` | string | Computed |
| **[cluster]** `/namespaceOverride` | string | Computed |
| **[cluster]** `/nodeExporter/enabled` | boolean | Computed |
| **[cluster]** `/nodeExporter/forceDeployDashboards` | boolean | Computed |
| **[cluster]** `/nodeExporter/operatingSystems/aix/enabled` | boolean | Computed |
| **[cluster]** `/nodeExporter/operatingSystems/darwin/enabled` | boolean | Computed |
| **[cluster]** `/nodeExporter/operatingSystems/linux/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/affinity` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/commonLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/configmaps` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/daemonsetAnnotations` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/dnsPolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/endpoints` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/env` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/extraArgs/[]` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/extraHostVolumeMounts` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/extraInitContainers` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/extraManifests` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/extraVolumeMounts` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/extraVolumes` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/fullnameOverride` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/global/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/global/imageRegistry` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/global/rbac/create` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/global/rbac/createAggregateClusterRoles` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/hostIPC` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/hostNetwork` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/hostPID` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/hostProcFsMount/mountPropagation` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/hostRootFsMount/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/hostRootFsMount/mountPropagation` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/hostSysFsMount/mountPropagation` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/image/digest` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/image/distroless` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/image/pullPolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/image/registry` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/image/repository` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/image/tag` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/containerSecurityContext` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/enableHostPort` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/enableProxyEndpointsHostPort` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/env` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/extraArgs` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/extraVolumeMounts` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/image/pullPolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/image/registry` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/image/repository` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/image/sha` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/image/tag` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/listenHost` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/port` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/portName` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/proxyEndpointsPort` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/resources` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/tls/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/kubeRBACProxy/tls/tlsClientAuth` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/livenessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/livenessProbe/httpGet/httpHeaders` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/livenessProbe/httpGet/scheme` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/livenessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/livenessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/livenessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/livenessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/nameOverride` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/namespaceOverride` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/extraCommands` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/fixes/rapl` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/fixes/slabinfo` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/image/pullPolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/image/registry` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/image/repository` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/image/sha` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/image/tag` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/permissionInitContainer/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/podAnnotations/cluster-autoscaler.kubernetes.io~1safe-to-evict` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/podLabels/jobLabel` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/apiVersion` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/attachMetadata/node` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/basicAuth` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/interval` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/jobLabel` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/labelLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/namespace` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/podTargetLabels` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/proxyUrl` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/relabelings` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/sampleLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/scheme` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/scrapeTimeout` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/selectorOverride` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/targetLabels` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/targetLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/monitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/apiVersion` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/attachMetadata/node` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/authorization` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/basicAuth` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/bearerTokenSecret` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/enableHttp2` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/filterRunning` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/followRedirects` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/honorLabels` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/honorTimestamps` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/interval` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/jobLabel` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/namespace` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/oauth2` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/params` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/path` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/podTargetLabels` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/scheme` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/scrapeTimeout` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/selectorOverride` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheus/podMonitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/prometheusScrape` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/rbac/create` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/rbac/pspEnabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/readinessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/readinessProbe/httpGet/httpHeaders` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/readinessProbe/httpGet/scheme` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/readinessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/readinessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/readinessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/readinessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/releaseLabel` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/resources` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/revisionHistoryLimit` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/secrets` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/securityContext/fsGroup` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/service/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/service/clusterIP` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/service/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/internalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/labels/jobLabel` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/listenOnAllInterfaces` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/service/port` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/service/portName` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/servicePort` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/service/targetPort` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/service/type` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/serviceAccount/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/sidecarHostVolumeMounts` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/sidecarVolumeMount` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/sidecars` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/terminationMessageParams/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/terminationMessageParams/terminationMessagePath` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/terminationMessageParams/terminationMessagePolicy` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/tlsSecret/caItem` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/tlsSecret/certItem` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/tlsSecret/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/tlsSecret/keyItem` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/tlsSecret/secretName` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/tlsSecret/volumeName` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/tolerations/[]/effect` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/tolerations/[]/operator` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/updateStrategy/rollingUpdate/maxUnavailable` | integer | Computed |
| **[cluster]** `/prometheus-node-exporter/updateStrategy/type` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/version` | string | Computed |
| **[cluster]** `/prometheus-node-exporter/verticalPodAutoscaler/controlledResources` | empty list | Computed |
| **[cluster]** `/prometheus-node-exporter/verticalPodAutoscaler/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-node-exporter/verticalPodAutoscaler/maxAllowed` | empty mapping | Computed |
| **[cluster]** `/prometheus-node-exporter/verticalPodAutoscaler/minAllowed` | empty mapping | Computed |
| **[cluster]** `/prometheus-windows-exporter/config` | string | Computed |
| **[cluster]** `/prometheus-windows-exporter/podLabels/jobLabel` | string | Computed |
| **[cluster]** `/prometheus-windows-exporter/prometheus/monitor/enabled` | boolean | Computed |
| **[cluster]** `/prometheus-windows-exporter/prometheus/monitor/jobLabel` | string | Computed |
| **[cluster]** `/prometheus-windows-exporter/releaseLabel` | boolean | Computed |
| **[cluster]** `/prometheus/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus/additionalRulesForClusterRole` | empty list | Computed |
| **[cluster]** `/prometheus/agentMode` | boolean | Computed |
| **[cluster]** `/prometheus/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/controlPlaneScrapeClass/authorization/credentialsFile` | string | Computed |
| **[cluster]** `/prometheus/controlPlaneScrapeClass/authorization/type` | string | Computed |
| **[cluster]** `/prometheus/controlPlaneScrapeClass/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/controlPlaneScrapeClass/name` | string | Computed |
| **[cluster]** `/prometheus/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/extraSecret/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/extraSecret/data` | empty mapping | Computed |
| **[cluster]** `/prometheus/ingress/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/ingress/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/ingress/hosts` | empty list | Computed |
| **[cluster]** `/prometheus/ingress/ingressClassName` | string | Computed |
| **[cluster]** `/prometheus/ingress/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/ingress/paths` | empty list | Computed |
| **[cluster]** `/prometheus/ingress/tls` | empty list | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/hostDomain` | string | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/hostPrefix` | string | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/ingressClassName` | string | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/paths` | empty list | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/tlsSecretName` | string | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/tlsSecretPerReplica/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/ingressPerReplica/tlsSecretPerReplica/prefix` | string | Computed |
| **[cluster]** `/prometheus/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/networkPolicy/flavor` | string | Computed |
| **[cluster]** `/prometheus/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/podDisruptionBudget/minAvailable` | integer | Computed |
| **[cluster]** `/prometheus/podDisruptionBudget/unhealthyPodEvictionPolicy` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalAlertManagerConfigs` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalAlertManagerConfigsSecret` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalAlertRelabelConfigs` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalAlertRelabelConfigsSecret` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalArgs` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalConfigString` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalPrometheusSecretsAnnotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalRemoteRead` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalRemoteWrite` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalScrapeConfigs` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/additionalScrapeConfigsSecret` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/affinity` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/alertingEndpoints` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/allowOverlappingBlocks` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/apiserverConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/arbitraryFSAccessThroughSMs` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/bodySizeLimit` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/configMaps` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/containers` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/convertClassicHistogramsToNHCB` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/disableAlerting` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/disableCompaction` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/dnsPolicy` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enableAdminAPI` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enableFeatures` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enableOTLPReceiver` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enableRemoteWriteReceiver` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedBodySizeLimit` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedKeepDroppedTargets` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedLabelLimit` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedLabelNameLengthLimit` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedLabelValueLengthLimit` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedNamespaceLabel` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedSampleLimit` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/enforcedTargetLimit` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/evaluationInterval` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/excludedFromEnforcement` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/exemplars` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/externalLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/externalUrl` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/hostAliases` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/hostNetwork` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/ignoreNamespaceSelectors` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/image/pullPolicy` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/image/registry` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/image/repository` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/image/sha` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/image/tag` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/initContainers` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/keepDroppedTargets` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/labelLimit` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/listenLocal` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/logFormat` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/logLevel` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/maximumStartupDurationSeconds` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/minReadySeconds` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/nameEscapingScheme` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/nameValidationScheme` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/otlp` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/overrideHonorLabels` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/overrideHonorTimestamps` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/paused` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/persistentVolumeClaimRetentionPolicy` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/podAntiAffinity` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/podAntiAffinityTopologyKey` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/podManagementPolicy` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/podMetadata` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/podMonitorNamespaceSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/podMonitorSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/podMonitorSelectorNilUsesHelmValues` | boolean | boolean |
| **[cluster]** `/prometheus/prometheusSpec/podTargetLabels` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/portName` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/priorityClassName` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/probeNamespaceSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/probeSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/probeSelectorNilUsesHelmValues` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/prometheusExternalLabelName` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/prometheusExternalLabelNameClear` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/prometheusRulesExcludedFromEnforce` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/query` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/queryLogFile` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/reloadStrategy` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/remoteRead` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/remoteWrite` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/remoteWriteDashboards` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/remoteWriteReceiverMessageVersions` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/replicaExternalLabelName` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/replicaExternalLabelNameClear` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/replicas` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/resources` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/retention` | string | string |
| **[cluster]** `/prometheus/prometheusSpec/retentionPercentage` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/retentionSize` | string | string |
| **[cluster]** `/prometheus/prometheusSpec/routePrefix` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/ruleNamespaceSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/ruleQueryOffset` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/ruleSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/ruleSelectorNilUsesHelmValues` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/rules` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/runtime` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/sampleLimit` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/schedulerName` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeClasses` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeClassicHistograms` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeConfigNamespaceSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeConfigSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeConfigSelectorNilUsesHelmValues` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeFailureLogFile` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeInterval` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeNativeHistograms` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeProtocols` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/scrapeTimeout` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/secrets` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/securityContext/fsGroup` | integer | integer |
| **[cluster]** `/prometheus/prometheusSpec/securityContext/runAsGroup` | integer | integer |
| **[cluster]** `/prometheus/prometheusSpec/securityContext/runAsNonRoot` | boolean | boolean |
| **[cluster]** `/prometheus/prometheusSpec/securityContext/runAsUser` | integer | integer |
| **[cluster]** `/prometheus/prometheusSpec/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/serviceDiscoveryRole` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/serviceMonitorNamespaceSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/serviceMonitorSelector` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/serviceMonitorSelectorNilUsesHelmValues` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/shardRetentionPolicy` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/shardingStrategy` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/shards` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/storageSpec/volumeClaimTemplate/spec/accessModes/[]` | string | string |
| **[cluster]** `/prometheus/prometheusSpec/storageSpec/volumeClaimTemplate/spec/resources/requests/storage` | string | string |
| **[cluster]** `/prometheus/prometheusSpec/storageSpec/volumeClaimTemplate/spec/storageClassName` | string | string |
| **[cluster]** `/prometheus/prometheusSpec/targetLimit` | integer | Computed |
| **[cluster]** `/prometheus/prometheusSpec/thanos` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/tolerations` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/tracingConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/tsdb/chunkEncoding` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/tsdb/outOfOrderTimeWindow` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/tsdb/staleSeriesCompactionThreshold` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/updateStrategy` | empty mapping | Computed |
| **[cluster]** `/prometheus/prometheusSpec/version` | string | Computed |
| **[cluster]** `/prometheus/prometheusSpec/volumeMounts` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/volumes` | empty list | Computed |
| **[cluster]** `/prometheus/prometheusSpec/walCompression` | boolean | Computed |
| **[cluster]** `/prometheus/prometheusSpec/web` | empty mapping | Computed |
| **[cluster]** `/prometheus/route/main/additionalRules` | empty list | Computed |
| **[cluster]** `/prometheus/route/main/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/route/main/apiVersion` | string | Computed |
| **[cluster]** `/prometheus/route/main/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/route/main/filters` | empty list | Computed |
| **[cluster]** `/prometheus/route/main/hostnames` | empty list | Computed |
| **[cluster]** `/prometheus/route/main/httpsRedirect` | boolean | Computed |
| **[cluster]** `/prometheus/route/main/kind` | string | Computed |
| **[cluster]** `/prometheus/route/main/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/route/main/matches/[]/path/type` | string | Computed |
| **[cluster]** `/prometheus/route/main/matches/[]/path/value` | string | Computed |
| **[cluster]** `/prometheus/route/main/parentRefs` | empty list | Computed |
| **[cluster]** `/prometheus/route/main/sessionPersistence` | empty mapping | Computed |
| **[cluster]** `/prometheus/route/main/timeouts` | empty mapping | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/additionalRules` | empty list | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/apiVersion` | string | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/filters` | empty list | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/hostDomain` | string | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/hostPrefix` | string | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/httpsRedirect` | boolean | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/kind` | string | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/matches/[]/path/type` | string | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/matches/[]/path/value` | string | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/parentRefs` | empty list | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/sessionPersistence` | empty mapping | Computed |
| **[cluster]** `/prometheus/routePerReplica/main/timeouts` | empty mapping | Computed |
| **[cluster]** `/prometheus/service/additionalPorts` | empty list | Computed |
| **[cluster]** `/prometheus/service/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/service/clusterIP` | string | Computed |
| **[cluster]** `/prometheus/service/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/service/externalIPs` | empty list | Computed |
| **[cluster]** `/prometheus/service/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheus/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/prometheus/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/prometheus/service/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/service/loadBalancerIP` | string | Computed |
| **[cluster]** `/prometheus/service/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/prometheus/service/nodePort` | integer | Computed |
| **[cluster]** `/prometheus/service/port` | integer | Computed |
| **[cluster]** `/prometheus/service/publishNotReadyAddresses` | boolean | Computed |
| **[cluster]** `/prometheus/service/reloaderWebPort` | integer | Computed |
| **[cluster]** `/prometheus/service/sessionAffinity` | string | Computed |
| **[cluster]** `/prometheus/service/sessionAffinityConfig/clientIP/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheus/service/targetPort` | integer | Computed |
| **[cluster]** `/prometheus/service/type` | string | Computed |
| **[cluster]** `/prometheus/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheus/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/prometheus/serviceAccount/createTokenSecret` | boolean | Computed |
| **[cluster]** `/prometheus/serviceAccount/name` | string | Computed |
| **[cluster]** `/prometheus/serviceMonitor/additionalEndpoints` | empty list | Computed |
| **[cluster]** `/prometheus/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/prometheus/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/prometheus/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/prometheus/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/prometheus/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/prometheus/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/prometheus/serviceMonitor/scheme` | string | Computed |
| **[cluster]** `/prometheus/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/prometheus/serviceMonitor/selfMonitor` | boolean | Computed |
| **[cluster]** `/prometheus/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/prometheus/serviceMonitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus/servicePerReplica/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/servicePerReplica/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/servicePerReplica/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheus/servicePerReplica/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/servicePerReplica/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/prometheus/servicePerReplica/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/prometheus/servicePerReplica/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/prometheus/servicePerReplica/nodePort` | integer | Computed |
| **[cluster]** `/prometheus/servicePerReplica/port` | integer | Computed |
| **[cluster]** `/prometheus/servicePerReplica/targetPort` | integer | Computed |
| **[cluster]** `/prometheus/servicePerReplica/type` | string | Computed |
| **[cluster]** `/prometheus/thanosIngress/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/thanosIngress/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/thanosIngress/hosts` | empty list | Computed |
| **[cluster]** `/prometheus/thanosIngress/ingressClassName` | string | Computed |
| **[cluster]** `/prometheus/thanosIngress/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/thanosIngress/nodePort` | integer | Computed |
| **[cluster]** `/prometheus/thanosIngress/paths` | empty list | Computed |
| **[cluster]** `/prometheus/thanosIngress/servicePort` | integer | Computed |
| **[cluster]** `/prometheus/thanosIngress/tls` | empty list | Computed |
| **[cluster]** `/prometheus/thanosService/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/thanosService/clusterIP` | string | Computed |
| **[cluster]** `/prometheus/thanosService/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/thanosService/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheus/thanosService/httpNodePort` | integer | Computed |
| **[cluster]** `/prometheus/thanosService/httpPort` | integer | Computed |
| **[cluster]** `/prometheus/thanosService/httpPortName` | string | Computed |
| **[cluster]** `/prometheus/thanosService/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/thanosService/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/prometheus/thanosService/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/prometheus/thanosService/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/thanosService/nodePort` | integer | Computed |
| **[cluster]** `/prometheus/thanosService/port` | integer | Computed |
| **[cluster]** `/prometheus/thanosService/portName` | string | Computed |
| **[cluster]** `/prometheus/thanosService/targetHttpPort` | string | Computed |
| **[cluster]** `/prometheus/thanosService/targetPort` | string | Computed |
| **[cluster]** `/prometheus/thanosService/type` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/httpNodePort` | integer | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/httpPort` | integer | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/httpPortName` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/labels` | empty mapping | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/loadBalancerIP` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/nodePort` | integer | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/port` | integer | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/portName` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/targetHttpPort` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/targetPort` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceExternal/type` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/prometheus/thanosServiceMonitor/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/thanosServiceMonitor/interval` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/prometheus/thanosServiceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/prometheus/thanosServiceMonitor/scheme` | string | Computed |
| **[cluster]** `/prometheus/thanosServiceMonitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheus/verticalPodAutoscaler/controlledResources` | empty list | Computed |
| **[cluster]** `/prometheus/verticalPodAutoscaler/enabled` | boolean | Computed |
| **[cluster]** `/prometheus/verticalPodAutoscaler/maxAllowed` | empty mapping | Computed |
| **[cluster]** `/prometheus/verticalPodAutoscaler/minAllowed` | empty mapping | Computed |
| **[cluster]** `/prometheus/verticalPodAutoscaler/updatePolicy/updateMode` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/caBundle` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/certManager/admissionCert/duration` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/certManager/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/certManager/rootCert/duration` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/createSecretJob/securityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/createSecretJob/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/createSecretJob/securityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/affinity` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/hostNetwork` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/image/pullPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/image/registry` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/image/repository` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/image/sha` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/image/tag` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/labels` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/livenessProbe/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/livenessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/livenessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/livenessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/livenessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/livenessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/podAnnotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/podDisruptionBudget/minAvailable` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/podDisruptionBudget/unhealthyPodEvictionPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/podLabels` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/promqlOptions` | empty list | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/readinessProbe/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/readinessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/readinessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/readinessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/readinessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/readinessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/replicas` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/resources` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/revisionHistoryLimit` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/securityContext/fsGroup` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/additionalPorts` | empty list | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/clusterIP` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/externalIPs` | empty list | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/labels` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/loadBalancerIP` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/nodePort` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/nodePortTls` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/service/type` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/serviceAccount/name` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/strategy` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/tls/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/tls/internalPort` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/tls/tlsMinVersion` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/deployment/tolerations` | empty list | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/failurePolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/matchConditions` | empty list | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/mutatingWebhookConfiguration/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/namespaceSelector` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/objectSelector` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/affinity` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/image/pullPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/image/registry` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/image/repository` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/image/sha` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/image/tag` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/podAnnotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/priorityClassName` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/resources` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/secretType` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/tolerations` | empty list | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patch/ttlSecondsAfterFinished` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patchWebhookJob/securityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patchWebhookJob/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/patchWebhookJob/securityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/admissionWebhooks/validatingWebhookConfiguration/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/affinity` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/alertmanagerConfigNamespaces` | empty list | Computed |
| **[cluster]** `/prometheusOperator/alertmanagerInstanceNamespaces` | empty list | Computed |
| **[cluster]** `/prometheusOperator/alertmanagerInstanceSelector` | string | Computed |
| **[cluster]** `/prometheusOperator/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheusOperator/containerSecurityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/prometheusOperator/containerSecurityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/prometheusOperator/containerSecurityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/prometheusOperator/denyNamespaces` | empty list | Computed |
| **[cluster]** `/prometheusOperator/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/env/GOGC` | string | Computed |
| **[cluster]** `/prometheusOperator/extraArgs` | empty list | Computed |
| **[cluster]** `/prometheusOperator/extraVolumeMounts` | empty list | Computed |
| **[cluster]** `/prometheusOperator/extraVolumes` | empty list | Computed |
| **[cluster]** `/prometheusOperator/featureGates` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/fullnameOverride` | string | Computed |
| **[cluster]** `/prometheusOperator/hostNetwork` | boolean | Computed |
| **[cluster]** `/prometheusOperator/image/pullPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/image/registry` | string | Computed |
| **[cluster]** `/prometheusOperator/image/repository` | string | Computed |
| **[cluster]** `/prometheusOperator/image/sha` | string | Computed |
| **[cluster]** `/prometheusOperator/image/tag` | string | Computed |
| **[cluster]** `/prometheusOperator/kubeletEndpointSliceEnabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/kubeletEndpointsEnabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/kubeletService/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/kubeletService/name` | string | Computed |
| **[cluster]** `/prometheusOperator/kubeletService/namespace` | string | Computed |
| **[cluster]** `/prometheusOperator/kubeletService/selector` | string | Computed |
| **[cluster]** `/prometheusOperator/labels` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/lifecycle` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/livenessProbe/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/livenessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/livenessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/livenessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/livenessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/livenessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/namespaces` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/networkPolicy/flavor` | string | Computed |
| **[cluster]** `/prometheusOperator/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/prometheusOperator/podAnnotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/podDisruptionBudget/minAvailable` | integer | Computed |
| **[cluster]** `/prometheusOperator/podDisruptionBudget/unhealthyPodEvictionPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/podLabels` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/prometheusConfigReloader/enableProbe` | boolean | Computed |
| **[cluster]** `/prometheusOperator/prometheusConfigReloader/image/registry` | string | Computed |
| **[cluster]** `/prometheusOperator/prometheusConfigReloader/image/repository` | string | Computed |
| **[cluster]** `/prometheusOperator/prometheusConfigReloader/image/sha` | string | Computed |
| **[cluster]** `/prometheusOperator/prometheusConfigReloader/image/tag` | string | Computed |
| **[cluster]** `/prometheusOperator/prometheusConfigReloader/resources` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/prometheusInstanceNamespaces` | empty list | Computed |
| **[cluster]** `/prometheusOperator/prometheusInstanceSelector` | string | Computed |
| **[cluster]** `/prometheusOperator/readinessProbe/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/readinessProbe/failureThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/readinessProbe/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/readinessProbe/periodSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/readinessProbe/successThreshold` | integer | Computed |
| **[cluster]** `/prometheusOperator/readinessProbe/timeoutSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/resources` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/revisionHistoryLimit` | integer | Computed |
| **[cluster]** `/prometheusOperator/secretFieldSelector` | string | Computed |
| **[cluster]** `/prometheusOperator/securityContext/fsGroup` | integer | Computed |
| **[cluster]** `/prometheusOperator/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/prometheusOperator/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/prometheusOperator/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/prometheusOperator/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/prometheusOperator/service/additionalPorts` | empty list | Computed |
| **[cluster]** `/prometheusOperator/service/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/service/clusterIP` | string | Computed |
| **[cluster]** `/prometheusOperator/service/externalIPs` | empty list | Computed |
| **[cluster]** `/prometheusOperator/service/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/prometheusOperator/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/prometheusOperator/service/labels` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/service/loadBalancerIP` | string | Computed |
| **[cluster]** `/prometheusOperator/service/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/prometheusOperator/service/nodePort` | integer | Computed |
| **[cluster]** `/prometheusOperator/service/nodePortTls` | integer | Computed |
| **[cluster]** `/prometheusOperator/service/type` | string | Computed |
| **[cluster]** `/prometheusOperator/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/prometheusOperator/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/prometheusOperator/serviceAccount/name` | string | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/scrapeTimeout` | string | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/selfMonitor` | boolean | Computed |
| **[cluster]** `/prometheusOperator/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/prometheusOperator/strategy` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/terminationGracePeriodSeconds` | integer | Computed |
| **[cluster]** `/prometheusOperator/thanosImage/registry` | string | Computed |
| **[cluster]** `/prometheusOperator/thanosImage/repository` | string | Computed |
| **[cluster]** `/prometheusOperator/thanosImage/sha` | string | Computed |
| **[cluster]** `/prometheusOperator/thanosImage/tag` | string | Computed |
| **[cluster]** `/prometheusOperator/thanosRulerInstanceNamespaces` | empty list | Computed |
| **[cluster]** `/prometheusOperator/thanosRulerInstanceSelector` | string | Computed |
| **[cluster]** `/prometheusOperator/tls/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/tls/internalPort` | integer | Computed |
| **[cluster]** `/prometheusOperator/tls/tlsMinVersion` | string | Computed |
| **[cluster]** `/prometheusOperator/tolerations` | empty list | Computed |
| **[cluster]** `/prometheusOperator/verticalPodAutoscaler/controlledResources` | empty list | Computed |
| **[cluster]** `/prometheusOperator/verticalPodAutoscaler/enabled` | boolean | Computed |
| **[cluster]** `/prometheusOperator/verticalPodAutoscaler/maxAllowed` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/verticalPodAutoscaler/minAllowed` | empty mapping | Computed |
| **[cluster]** `/prometheusOperator/verticalPodAutoscaler/updatePolicy/updateMode` | string | Computed |
| **[cluster]** `/thanosRuler/annotations` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/enabled` | boolean | Computed |
| **[cluster]** `/thanosRuler/extraSecret/annotations` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/extraSecret/data` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/ingress/annotations` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/ingress/enabled` | boolean | Computed |
| **[cluster]** `/thanosRuler/ingress/hosts` | empty list | Computed |
| **[cluster]** `/thanosRuler/ingress/ingressClassName` | string | Computed |
| **[cluster]** `/thanosRuler/ingress/labels` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/ingress/paths` | empty list | Computed |
| **[cluster]** `/thanosRuler/ingress/tls` | empty list | Computed |
| **[cluster]** `/thanosRuler/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/thanosRuler/podDisruptionBudget/minAvailable` | integer | Computed |
| **[cluster]** `/thanosRuler/podDisruptionBudget/unhealthyPodEvictionPolicy` | string | Computed |
| **[cluster]** `/thanosRuler/route/main/additionalRules` | empty list | Computed |
| **[cluster]** `/thanosRuler/route/main/annotations` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/route/main/apiVersion` | string | Computed |
| **[cluster]** `/thanosRuler/route/main/enabled` | boolean | Computed |
| **[cluster]** `/thanosRuler/route/main/filters` | empty list | Computed |
| **[cluster]** `/thanosRuler/route/main/hostnames` | empty list | Computed |
| **[cluster]** `/thanosRuler/route/main/httpsRedirect` | boolean | Computed |
| **[cluster]** `/thanosRuler/route/main/kind` | string | Computed |
| **[cluster]** `/thanosRuler/route/main/labels` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/route/main/matches/[]/path/type` | string | Computed |
| **[cluster]** `/thanosRuler/route/main/matches/[]/path/value` | string | Computed |
| **[cluster]** `/thanosRuler/route/main/parentRefs` | empty list | Computed |
| **[cluster]** `/thanosRuler/route/main/sessionPersistence` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/route/main/timeouts` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/service/additionalPorts` | empty list | Computed |
| **[cluster]** `/thanosRuler/service/annotations` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/service/clusterIP` | string | Computed |
| **[cluster]** `/thanosRuler/service/enabled` | boolean | Computed |
| **[cluster]** `/thanosRuler/service/externalIPs` | empty list | Computed |
| **[cluster]** `/thanosRuler/service/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/thanosRuler/service/ipDualStack/enabled` | boolean | Computed |
| **[cluster]** `/thanosRuler/service/ipDualStack/ipFamilies/[]` | string | Computed |
| **[cluster]** `/thanosRuler/service/ipDualStack/ipFamilyPolicy` | string | Computed |
| **[cluster]** `/thanosRuler/service/labels` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/service/loadBalancerIP` | string | Computed |
| **[cluster]** `/thanosRuler/service/loadBalancerSourceRanges` | empty list | Computed |
| **[cluster]** `/thanosRuler/service/nodePort` | integer | Computed |
| **[cluster]** `/thanosRuler/service/port` | integer | Computed |
| **[cluster]** `/thanosRuler/service/targetPort` | integer | Computed |
| **[cluster]** `/thanosRuler/service/type` | string | Computed |
| **[cluster]** `/thanosRuler/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/thanosRuler/serviceAccount/name` | string | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/additionalEndpoints` | empty list | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/labelLimit` | integer | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/labelNameLengthLimit` | integer | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/labelValueLengthLimit` | integer | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/proxyUrl` | string | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/sampleLimit` | integer | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/scheme` | string | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/scrapeClass` | string | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/selfMonitor` | boolean | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/targetLimit` | integer | Computed |
| **[cluster]** `/thanosRuler/serviceMonitor/tlsConfig` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/additionalArgs` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/additionalConfig` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/additionalConfigString` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/affinity` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/alertDropLabels` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/alertRelabelConfigFile` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/alertRelabelConfigs/existingSecret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/alertRelabelConfigs/secret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/alertmanagersConfig/existingSecret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/alertmanagersConfig/secret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/containers` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/dnsPolicy` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/enableFeatures` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/enforcedNamespaceLabel` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/evaluationInterval` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/excludedFromEnforcement` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/externalPrefixNilUsesHelmValues` | boolean | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/extraEnv` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/grpcServerTlsConfig` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/hostAliases` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/image/registry` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/image/repository` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/image/sha` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/image/tag` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/imagePullPolicy` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/initContainers` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/labels` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/listenLocal` | boolean | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/logFormat` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/logLevel` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/nodeSelector/kubernetes.io~1os` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/objectStorageConfig/existingSecret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/objectStorageConfig/secret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/objectStorageConfigFile` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/paused` | boolean | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/podAntiAffinity` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/podAntiAffinityTopologyKey` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/podManagementPolicy` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/podMetadata` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/portName` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/priorityClassName` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/queryConfig/existingSecret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/queryConfig/secret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/queryEndpoints` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/remoteWrite` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/replicas` | integer | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/resendDelay` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/resources` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/retention` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/routePrefix` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/ruleGracePeriod` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/ruleNamespaceSelector` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/ruleOutageTolerance` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/ruleQueryOffset` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/ruleSelector` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/ruleSelectorNilUsesHelmValues` | boolean | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/schedulerName` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/securityContext/fsGroup` | integer | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/storage` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/tolerations` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/tracingConfig/existingSecret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/tracingConfig/secret` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/tracingConfigFile` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/updateStrategy` | empty mapping | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/version` | string | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/volumeMounts` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/volumes` | empty list | Computed |
| **[cluster]** `/thanosRuler/thanosRulerSpec/web` | empty mapping | Computed |
| **[cluster]** `/windowsMonitoring/enabled` | boolean | Computed |

</details>

<details>
<summary>hmlab-monitoring/hmlab-odoo-events@2</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/alloy/clustering/enabled` | boolean | Computed |
| **[cluster]** `/alloy/clustering/name` | string | Computed |
| **[cluster]** `/alloy/clustering/portName` | string | Computed |
| **[cluster]** `/alloy/command` | empty list | Computed |
| **[cluster]** `/alloy/configMap/content` | string | string |
| **[cluster]** `/alloy/configMap/create` | boolean | Computed |
| **[cluster]** `/alloy/enableHttpServerPort` | boolean | Computed |
| **[cluster]** `/alloy/enableReporting` | boolean | boolean |
| **[cluster]** `/alloy/envFrom` | empty list | Computed |
| **[cluster]** `/alloy/extraArgs` | empty list | Computed |
| **[cluster]** `/alloy/extraEnv` | empty list | Computed |
| **[cluster]** `/alloy/extraPorts` | empty list | Computed |
| **[cluster]** `/alloy/hostAliases` | empty list | Computed |
| **[cluster]** `/alloy/initialDelaySeconds` | integer | Computed |
| **[cluster]** `/alloy/lifecycle` | empty mapping | Computed |
| **[cluster]** `/alloy/listenAddr` | string | Computed |
| **[cluster]** `/alloy/listenPort` | integer | Computed |
| **[cluster]** `/alloy/listenScheme` | string | Computed |
| **[cluster]** `/alloy/livenessProbe` | empty mapping | Computed |
| **[cluster]** `/alloy/mounts/dockercontainers` | boolean | Computed |
| **[cluster]** `/alloy/mounts/extra` | empty list | Computed |
| **[cluster]** `/alloy/mounts/varlog` | boolean | Computed |
| **[cluster]** `/alloy/resizePolicy` | empty list | Computed |
| **[cluster]** `/alloy/resources` | empty mapping | Computed |
| **[cluster]** `/alloy/securityContext` | empty mapping | Computed |
| **[cluster]** `/alloy/stabilityLevel` | string | Computed |
| **[cluster]** `/alloy/storagePath` | string | Computed |
| **[cluster]** `/alloy/timeoutSeconds` | integer | Computed |
| **[cluster]** `/alloy/uiPathPrefix` | string | Computed |
| **[cluster]** `/configReloader/customArgs` | empty list | Computed |
| **[cluster]** `/configReloader/enabled` | boolean | Computed |
| **[cluster]** `/configReloader/image/digest` | string | Computed |
| **[cluster]** `/configReloader/image/pullPolicy` | string | Computed |
| **[cluster]** `/configReloader/image/registry` | string | Computed |
| **[cluster]** `/configReloader/image/repository` | string | Computed |
| **[cluster]** `/configReloader/image/tag` | string | Computed |
| **[cluster]** `/configReloader/resizePolicy` | empty list | Computed |
| **[cluster]** `/configReloader/resources/requests/cpu` | string | Computed |
| **[cluster]** `/configReloader/resources/requests/memory` | string | Computed |
| **[cluster]** `/configReloader/securityContext/allowPrivilegeEscalation` | boolean | Computed |
| **[cluster]** `/configReloader/securityContext/capabilities/drop/[]` | string | Computed |
| **[cluster]** `/configReloader/securityContext/readOnlyRootFilesystem` | boolean | Computed |
| **[cluster]** `/configReloader/securityContext/runAsGroup` | integer | Computed |
| **[cluster]** `/configReloader/securityContext/runAsNonRoot` | boolean | Computed |
| **[cluster]** `/configReloader/securityContext/runAsUser` | integer | Computed |
| **[cluster]** `/configReloader/securityContext/seccompProfile/type` | string | Computed |
| **[cluster]** `/controller/affinity` | empty mapping | Computed |
| **[cluster]** `/controller/autoscaling/enabled` | boolean | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/enabled` | boolean | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/externalHPA` | boolean | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/maxReplicas` | integer | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/minReplicas` | integer | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/scaleDown/policies` | empty list | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/scaleDown/selectPolicy` | string | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/scaleDown/stabilizationWindowSeconds` | integer | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/scaleUp/policies` | empty list | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/scaleUp/selectPolicy` | string | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/scaleUp/stabilizationWindowSeconds` | integer | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/targetCPUUtilizationPercentage` | integer | Computed |
| **[cluster]** `/controller/autoscaling/horizontal/targetMemoryUtilizationPercentage` | integer | Computed |
| **[cluster]** `/controller/autoscaling/maxReplicas` | integer | Computed |
| **[cluster]** `/controller/autoscaling/minReplicas` | integer | Computed |
| **[cluster]** `/controller/autoscaling/scaleDown/policies` | empty list | Computed |
| **[cluster]** `/controller/autoscaling/scaleDown/selectPolicy` | string | Computed |
| **[cluster]** `/controller/autoscaling/scaleDown/stabilizationWindowSeconds` | integer | Computed |
| **[cluster]** `/controller/autoscaling/scaleUp/policies` | empty list | Computed |
| **[cluster]** `/controller/autoscaling/scaleUp/selectPolicy` | string | Computed |
| **[cluster]** `/controller/autoscaling/scaleUp/stabilizationWindowSeconds` | integer | Computed |
| **[cluster]** `/controller/autoscaling/targetCPUUtilizationPercentage` | integer | Computed |
| **[cluster]** `/controller/autoscaling/targetMemoryUtilizationPercentage` | integer | Computed |
| **[cluster]** `/controller/autoscaling/vertical/enabled` | boolean | Computed |
| **[cluster]** `/controller/autoscaling/vertical/recommenders` | empty list | Computed |
| **[cluster]** `/controller/autoscaling/vertical/resourcePolicy/containerPolicies/[]/containerName` | string | Computed |
| **[cluster]** `/controller/autoscaling/vertical/resourcePolicy/containerPolicies/[]/controlledResources/[]` | string | Computed |
| **[cluster]** `/controller/autoscaling/vertical/resourcePolicy/containerPolicies/[]/controlledValues` | string | Computed |
| **[cluster]** `/controller/autoscaling/vertical/resourcePolicy/containerPolicies/[]/maxAllowed` | empty mapping | Computed |
| **[cluster]** `/controller/autoscaling/vertical/resourcePolicy/containerPolicies/[]/minAllowed` | empty mapping | Computed |
| **[cluster]** `/controller/dnsConfig` | empty mapping | Computed |
| **[cluster]** `/controller/dnsPolicy` | string | Computed |
| **[cluster]** `/controller/enableStatefulSetAutoDeletePVC` | boolean | Computed |
| **[cluster]** `/controller/extraAnnotations` | empty mapping | Computed |
| **[cluster]** `/controller/extraContainers` | empty list | Computed |
| **[cluster]** `/controller/extraLabels` | empty mapping | Computed |
| **[cluster]** `/controller/hostNetwork` | boolean | Computed |
| **[cluster]** `/controller/hostPID` | boolean | Computed |
| **[cluster]** `/controller/initContainers` | empty list | Computed |
| **[cluster]** `/controller/minReadySeconds` | integer | Computed |
| **[cluster]** `/controller/nodeSelector` | empty mapping | Computed |
| **[cluster]** `/controller/parallelRollout` | boolean | Computed |
| **[cluster]** `/controller/podAnnotations` | empty mapping | Computed |
| **[cluster]** `/controller/podDisruptionBudget/enabled` | boolean | Computed |
| **[cluster]** `/controller/podLabels` | empty mapping | Computed |
| **[cluster]** `/controller/priorityClassName` | string | Computed |
| **[cluster]** `/controller/replicas` | integer | integer |
| **[cluster]** `/controller/revisionHistoryLimit` | integer | Computed |
| **[cluster]** `/controller/tolerations` | empty list | Computed |
| **[cluster]** `/controller/topologySpreadConstraints` | empty list | Computed |
| **[cluster]** `/controller/type` | string | string |
| **[cluster]** `/controller/updateStrategy` | empty mapping | Computed |
| **[cluster]** `/controller/volumeClaimTemplates` | empty list | Computed |
| **[cluster]** `/controller/volumes/extra` | empty list | Computed |
| **[cluster]** `/crds/create` | boolean | Computed |
| **[cluster]** `/crds/global/image/pullPolicy` | string | Computed |
| **[cluster]** `/crds/global/image/pullSecrets` | empty list | Computed |
| **[cluster]** `/crds/global/image/registry` | string | Computed |
| **[cluster]** `/crds/global/podSecurityContext` | empty mapping | Computed |
| **[cluster]** `/extraObjects` | empty list | Computed |
| **[cluster]** `/global/image/pullPolicy` | string | Computed |
| **[cluster]** `/global/image/pullSecrets` | empty list | Computed |
| **[cluster]** `/global/image/registry` | string | Computed |
| **[cluster]** `/global/podSecurityContext` | empty mapping | Computed |
| **[cluster]** `/image/distroless` | boolean | Computed |
| **[cluster]** `/image/pullPolicy` | string | Computed |
| **[cluster]** `/image/pullSecrets` | empty list | Computed |
| **[cluster]** `/image/registry` | string | Computed |
| **[cluster]** `/image/repository` | string | Computed |
| **[cluster]** `/ingress/annotations` | empty mapping | Computed |
| **[cluster]** `/ingress/enabled` | boolean | Computed |
| **[cluster]** `/ingress/extraPaths` | empty list | Computed |
| **[cluster]** `/ingress/faroPort` | integer | Computed |
| **[cluster]** `/ingress/hosts/[]` | string | Computed |
| **[cluster]** `/ingress/labels` | empty mapping | Computed |
| **[cluster]** `/ingress/path` | string | Computed |
| **[cluster]** `/ingress/pathType` | string | Computed |
| **[cluster]** `/ingress/tls` | empty list | Computed |
| **[cluster]** `/networkPolicy/egress/[]` | empty mapping | Computed |
| **[cluster]** `/networkPolicy/enabled` | boolean | Computed |
| **[cluster]** `/networkPolicy/flavor` | string | Computed |
| **[cluster]** `/networkPolicy/ingress/[]` | empty mapping | Computed |
| **[cluster]** `/networkPolicy/policyTypes/[]` | string | Computed |
| **[cluster]** `/rbac/clusterRules/[]/apiGroups/[]` | string | Computed |
| **[cluster]** `/rbac/clusterRules/[]/nonResourceURLs/[]` | string | Computed |
| **[cluster]** `/rbac/clusterRules/[]/resources/[]` | string | Computed |
| **[cluster]** `/rbac/clusterRules/[]/verbs/[]` | string | Computed |
| **[cluster]** `/rbac/create` | boolean | boolean |
| **[cluster]** `/rbac/namespaces` | empty list | Computed |
| **[cluster]** `/rbac/rules/[]/apiGroups/[]` | string | Computed |
| **[cluster]** `/rbac/rules/[]/resources/[]` | string | Computed |
| **[cluster]** `/rbac/rules/[]/verbs/[]` | string | Computed |
| **[cluster]** `/service/annotations` | empty mapping | Computed |
| **[cluster]** `/service/clusterIP` | string | Computed |
| **[cluster]** `/service/enabled` | boolean | Computed |
| **[cluster]** `/service/externalTrafficPolicy` | string | Computed |
| **[cluster]** `/service/internalTrafficPolicy` | string | Computed |
| **[cluster]** `/service/nodePort` | integer | Computed |
| **[cluster]** `/service/trafficDistribution` | string | Computed |
| **[cluster]** `/service/type` | string | Computed |
| **[cluster]** `/serviceAccount/additionalLabels` | empty mapping | Computed |
| **[cluster]** `/serviceAccount/annotations` | empty mapping | Computed |
| **[cluster]** `/serviceAccount/automountServiceAccountToken` | boolean | Computed |
| **[cluster]** `/serviceAccount/create` | boolean | Computed |
| **[cluster]** `/serviceAccount/name` | string | string |
| **[cluster]** `/serviceMonitor/additionalLabels/release` | string | string |
| **[cluster]** `/serviceMonitor/enabled` | boolean | boolean |
| **[cluster]** `/serviceMonitor/interval` | string | Computed |
| **[cluster]** `/serviceMonitor/metricRelabelings` | empty list | Computed |
| **[cluster]** `/serviceMonitor/relabelings` | empty list | Computed |
| **[cluster]** `/serviceMonitor/tlsConfig` | empty mapping | Computed |

</details>

<details>
<summary>hmlab-platform/hmlab-registry@5</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/authSecret` | string | Computed |
| **[cluster]** `/gateway/dataPlaneNamespace` | string | string |
| **[cluster]** `/gateway/listener` | string | string |
| **[cluster]** `/gateway/name` | string | string |
| **[cluster]** `/gateway/namespace` | string | string |
| **[cluster]** `/host` | string | string |
| **[cluster]** `/legacyRoute/host` | string | string |
| **[cluster]** `/legacyRoute/listener` | string | string |
| **[cluster]** `/proxyImage` | string | Computed |
| **[cluster]** `/registryImage` | string | Computed |
| **[cluster]** `/resources/limits/memory` | string | Computed |
| **[cluster]** `/resources/requests/cpu` | string | Computed |
| **[cluster]** `/resources/requests/memory` | string | Computed |
| **[cluster]** `/storage/className` | string | string |
| **[cluster]** `/storage/size` | string | string |

</details>

<details>
<summary>hmlab-platform/platform-setup@179</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/auth/existingSecret` | string | string |
| **[cluster]** `/baseDomain` | string | string |
| **[cluster]** `/catalog/caSecret` | string | string |
| **[cluster]** `/catalog/enabled` | boolean | boolean |
| **[cluster]** `/catalog/existingSecret` | string | string |
| **[cluster]** `/catalog/host` | string | string |
| **[cluster]** `/catalog/image` | string | string |
| **[cluster]** `/catalog/imagePullSecret` | string | string |
| **[cluster]** `/gateway/enabled` | boolean | boolean |
| **[cluster]** `/gateway/hsts` | string | string |
| **[cluster]** `/gateway/httpListener` | string | string |
| **[cluster]** `/gateway/httpsListener` | string | string |
| **[cluster]** `/gateway/name` | string | string |
| **[cluster]** `/gateway/namespace` | string | string |
| **[cluster]** `/gateway/redirect` | boolean | boolean |
| **[cluster]** `/github/addonPilot` | boolean | boolean |
| **[cluster]** `/github/allowedUsers/[]` | string | string |
| **[cluster]** `/github/enabled` | boolean | boolean |
| **[cluster]** `/github/existingSecret` | string | string |
| **[cluster]** `/github/grafanaDashboard` | string | string |
| **[cluster]** `/github/host` | string | string |
| **[cluster]** `/github/installationId` | string | string |
| **[cluster]** `/github/linkExistingRepository` | boolean | boolean |
| **[cluster]** `/github/login/existingSecret` | string | string |
| **[cluster]** `/github/owner` | string | string |
| **[cluster]** `/github/personal` | boolean | boolean |
| **[cluster]** `/github/project` | string | string |
| **[cluster]** `/github/prometheusUrl` | string | string |
| **[cluster]** `/github/provisioning/backups/allowedCIDR` | string | string |
| **[cluster]** `/github/provisioning/backups/bucket` | string | string |
| **[cluster]** `/github/provisioning/backups/caSecret` | string | string |
| **[cluster]** `/github/provisioning/backups/enabled` | boolean | boolean |
| **[cluster]** `/github/provisioning/backups/endpoint` | string | string |
| **[cluster]** `/github/provisioning/backups/existingSecret` | string | string |
| **[cluster]** `/github/provisioning/backups/importDatabaseSize` | string | string |
| **[cluster]** `/github/provisioning/backups/importMaxExpandedBytes` | integer | integer |
| **[cluster]** `/github/provisioning/backups/importMaxUploadBytes` | integer | integer |
| **[cluster]** `/github/provisioning/backups/importScratchSize` | string | string |
| **[cluster]** `/github/provisioning/backups/importTimeoutSeconds` | integer | integer |
| **[cluster]** `/github/provisioning/backups/prefix` | string | string |
| **[cluster]** `/github/provisioning/backups/region` | string | string |
| **[cluster]** `/github/provisioning/backups/schedule` | string | string |
| **[cluster]** `/github/provisioning/backups/scratchSize` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/allowProduction` | boolean | boolean |
| **[cluster]** `/github/provisioning/backups/sftp/allowedProductionEnvironments/[]` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/apiUrl` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/caSecret` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/enabled` | boolean | boolean |
| **[cluster]** `/github/provisioning/backups/sftp/host` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/hostFingerprint` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/importDatabaseSize` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/importMaxExpandedBytes` | integer | integer |
| **[cluster]** `/github/provisioning/backups/sftp/importScratchSize` | string | string |
| **[cluster]** `/github/provisioning/backups/sftp/maxUploadBytes` | integer | integer |
| **[cluster]** `/github/provisioning/backups/sftp/port` | integer | integer |
| **[cluster]** `/github/provisioning/backups/sftp/projectAccess` | boolean | boolean |
| **[cluster]** `/github/provisioning/backups/sftp/tokenSecret` | string | string |
| **[cluster]** `/github/provisioning/backups/timeoutSeconds` | integer | integer |
| **[cluster]** `/github/provisioning/branchDeletion/reconcileMissing` | boolean | boolean |
| **[cluster]** `/github/provisioning/buildBackupSize` | string | string |
| **[cluster]** `/github/provisioning/buildSourceArchiveMaxMiB` | integer | integer |
| **[cluster]** `/github/provisioning/buildTestDatabaseSize` | string | string |
| **[cluster]** `/github/provisioning/buildTimeoutSeconds` | integer | integer |
| **[cluster]** `/github/provisioning/buildsEnabled` | boolean | boolean |
| **[cluster]** `/github/provisioning/checkLocalCapacity` | boolean | boolean |
| **[cluster]** `/github/provisioning/cloudflareDns/address` | string | string |
| **[cluster]** `/github/provisioning/cloudflareDns/existingSecret` | string | string |
| **[cluster]** `/github/provisioning/cloudflareDns/zoneId` | string | string |
| **[cluster]** `/github/provisioning/connectTicketVersion` | integer | integer |
| **[cluster]** `/github/provisioning/databaseInstances` | integer | integer |
| **[cluster]** `/github/provisioning/existingSecret` | string | string |
| **[cluster]** `/github/provisioning/gatewayDataPlaneNamespace` | string | string |
| **[cluster]** `/github/provisioning/httpsListener` | string | string |
| **[cluster]** `/github/provisioning/legacyProjectStorageClass` | string | string |
| **[cluster]** `/github/provisioning/localVolumeRecycling/enabled` | boolean | boolean |
| **[cluster]** `/github/provisioning/localVolumeRecycling/nodes/[]` | string | string |
| **[cluster]** `/github/provisioning/localVolumeRecycling/rootPath` | string | string |
| **[cluster]** `/github/provisioning/namespace` | string | string |
| **[cluster]** `/github/provisioning/nginxImage` | string | string |
| **[cluster]** `/github/provisioning/odooImage` | string | string |
| **[cluster]** `/github/provisioning/odooReleases/[]/addonsPath` | string | string |
| **[cluster]** `/github/provisioning/odooReleases/[]/edition` | string | string |
| **[cluster]** `/github/provisioning/odooReleases/[]/id` | string | string |
| **[cluster]** `/github/provisioning/odooReleases/[]/image` | string | string |
| **[cluster]** `/github/provisioning/odooReleases/[]/imagePullSecret` | string | string |
| **[cluster]** `/github/provisioning/odooReleases/[]/platformModulesInImage` | boolean | boolean |
| **[cluster]** `/github/provisioning/odooReleases/[]/version` | string | string |
| **[cluster]** `/github/provisioning/postgresImage` | string | string |
| **[cluster]** `/github/provisioning/projectCapacity/enabled` | boolean | boolean |
| **[cluster]** `/github/provisioning/projectCapacity/environmentCpu` | string | string |
| **[cluster]** `/github/provisioning/proxy/envoyPolicy` | boolean | boolean |
| **[cluster]** `/github/provisioning/proxy/maxUploadMiB` | integer | integer |
| **[cluster]** `/github/provisioning/proxy/mode` | string | string |
| **[cluster]** `/github/provisioning/proxy/redirectHTTP` | boolean | boolean |
| **[cluster]** `/github/provisioning/proxy/trustedProxyCIDRs/[]` | string | string |
| **[cluster]** `/github/provisioning/reservedNames/[]` | string | string |
| **[cluster]** `/github/provisioning/scopedJobDatabaseEgress` | boolean | boolean |
| **[cluster]** `/github/provisioning/shellEnabled` | boolean | boolean |
| **[cluster]** `/github/provisioning/stagingCapacity/buildBackupSize` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/diskMountpoint` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/diskReserve` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/enabled` | boolean | boolean |
| **[cluster]** `/github/provisioning/stagingCapacity/environmentCpu` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/environmentMemory` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/maxPerProject` | integer | integer |
| **[cluster]** `/github/provisioning/stagingCapacity/maxTotal` | integer | integer |
| **[cluster]** `/github/provisioning/stagingCapacity/memoryReserve` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/operatorDeployment` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/operatorNamespace` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/storageClass` | string | string |
| **[cluster]** `/github/provisioning/stagingCapacity/storageSize` | string | string |
| **[cluster]** `/github/provisioning/storageClass` | string | string |
| **[cluster]** `/github/provisioning/storageSize` | string | string |
| **[cluster]** `/github/workloadDeployment` | string | string |
| **[cluster]** `/github/workloadNamespace` | string | string |
| **[cluster]** `/image` | string | string |
| **[cluster]** `/managedSaasReleases/9a9ef4fc-8c76-4473-8fe6-350bd2d7275c/image` | string | string |
| **[cluster]** `/managedSaasReleases/9a9ef4fc-8c76-4473-8fe6-350bd2d7275c/odooRelease` | string | string |
| **[cluster]** `/managedSaasReleases/9a9ef4fc-8c76-4473-8fe6-350bd2d7275c/package` | string | string |
| **[cluster]** `/managedSaasReleases/9a9ef4fc-8c76-4473-8fe6-350bd2d7275c/repository` | string | string |
| **[cluster]** `/managedSaasReleases/9a9ef4fc-8c76-4473-8fe6-350bd2d7275c/revision` | string | string |
| **[cluster]** `/managedSaasReleases/9a9ef4fc-8c76-4473-8fe6-350bd2d7275c/seedSecrets/[]` | string | string |
| **[cluster]** `/managedSaasReleases/9a9ef4fc-8c76-4473-8fe6-350bd2d7275c/seedSha256` | string | string |
| **[cluster]** `/managedSaasSecret` | string | string |
| **[cluster]** `/portalHost` | string | string |
| **[cluster]** `/postgres/clusterName` | string | string |
| **[cluster]** `/postgres/image` | string | string |
| **[cluster]** `/postgres/instances` | integer | integer |
| **[cluster]** `/postgres/size` | string | string |
| **[cluster]** `/postgres/storageClass` | string | string |
| **[cluster]** `/postgres/topologyKey` | string | string |
| **[cluster]** `/resources/limits/memory` | string | string |
| **[cluster]** `/resources/requests/cpu` | string | string |
| **[cluster]** `/resources/requests/memory` | string | string |
| **[cluster]** `/saasPackageReaderSecret` | string | Computed |
| **[cluster]** `/saasRuntimeNamespace` | string | string |
| **[cluster]** `/saasRuntimeShell` | boolean | boolean |
| **[cluster]** `/saasStoreReportSecret` | string | string |
| **[cluster]** `/saasStoreReportUrl` | string | string |

</details>

<details>
<summary>hmlab-platform/platform-ui-preview@64</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/envoyNamespace` | string | Computed |
| **[cluster]** `/gateway/hsts` | string | string |
| **[cluster]** `/gateway/listener` | string | string |
| **[cluster]** `/gateway/name` | string | Computed |
| **[cluster]** `/gateway/namespace` | string | Computed |
| **[cluster]** `/host` | string | string |
| **[cluster]** `/image` | string | Computed |
| **[cluster]** `/live/enabled` | boolean | boolean |
| **[cluster]** `/live/serve` | boolean | boolean |
| **[cluster]** `/resources/limits/cpu` | string | Computed |
| **[cluster]** `/resources/limits/memory` | string | Computed |
| **[cluster]** `/resources/requests/cpu` | string | Computed |
| **[cluster]** `/resources/requests/memory` | string | Computed |

</details>

<details>
<summary>hmlab-transfer/hmlab-sftp@4</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/hostKeySecret` | string | string |
| **[cluster]** `/image` | string | string |
| **[cluster]** `/imagePullSecrets` | empty list | Computed |
| **[cluster]** `/loadBalancer/annotations/metallb.io~1address-pool` | string | string |
| **[cluster]** `/loadBalancer/annotations/metallb.io~1loadBalancerIPs` | string | string |
| **[cluster]** `/loadBalancer/enabled` | boolean | boolean |
| **[cluster]** `/portalNamespace` | string | Computed |
| **[cluster]** `/portalRelease` | string | Computed |
| **[cluster]** `/requireClientIPs` | boolean | boolean |
| **[cluster]** `/sourceCIDRs/[]` | string | string |
| **[cluster]** `/stagingCapacityBytes` | integer | integer |
| **[cluster]** `/stagingStorage` | string | string |
| **[cluster]** `/storageClass` | string | string |
| **[cluster]** `/tlsSecret` | string | string |
| **[cluster]** `/tokenSecret` | string | string |
| **[cluster]** `/vpnCIDRs` | empty list | Computed |

</details>

<details>
<summary>odootec-store/odootec-store@41</summary>

| Path | Effective type | Stored override type |
| --- | --- | --- |
| **[cluster]** `/acceptRequests` | boolean | boolean |
| **[cluster]** `/cnpgCluster` | string | string |
| **[cluster]** `/cspReportOnly` | boolean | boolean |
| **[cluster]** `/databaseCaSecret` | string | Computed |
| **[cluster]** `/databaseSecret` | string | Computed |
| **[cluster]** `/gateway/hsts` | string | string |
| **[cluster]** `/gateway/listener` | string | Computed |
| **[cluster]** `/gateway/name` | string | Computed |
| **[cluster]** `/gateway/namespace` | string | Computed |
| **[cluster]** `/hmlabSecret` | string | string |
| **[cluster]** `/host` | string | string |
| **[cluster]** `/image` | string | string |
| **[cluster]** `/imagePullSecret` | string | string |
| **[cluster]** `/initializeSchema` | boolean | boolean |
| **[cluster]** `/managedHmlabSecret` | string | string |
| **[cluster]** `/managedTestEmail` | string | string |
| **[cluster]** `/preview` | boolean | boolean |
| **[cluster]** `/reportingSecret` | string | string |
| **[cluster]** `/smtpSecret` | string | string |

</details>

## Rendered portal runtime keys

**[cluster]** The two runtime JSON objects in `hmlab-platform/platform-setup-app` were parsed in memory. Evidence — [configuration commands](#configuration-evidence-commands).

<details>
<summary>defaults.json</summary>

| Path | Type |
| --- | --- |
| **[cluster]** `/baseDomain` | string |
| **[cluster]** `/clusterName` | string |
| **[cluster]** `/image` | string |
| **[cluster]** `/instances` | integer |
| **[cluster]** `/size` | string |
| **[cluster]** `/storageClass` | string |
| **[cluster]** `/topologyKey` | string |

</details>

<details>
<summary>github.json</summary>

| Path | Type |
| --- | --- |
| **[cluster]** `/addonPilot` | boolean |
| **[cluster]** `/allowedUsers/[]` | string |
| **[cluster]** `/enabled` | boolean |
| **[cluster]** `/existingSecret` | string |
| **[cluster]** `/grafanaDashboard` | string |
| **[cluster]** `/host` | string |
| **[cluster]** `/installationId` | string |
| **[cluster]** `/linkExistingRepository` | boolean |
| **[cluster]** `/login/existingSecret` | string |
| **[cluster]** `/origin` | string |
| **[cluster]** `/owner` | string |
| **[cluster]** `/personal` | boolean |
| **[cluster]** `/project` | string |
| **[cluster]** `/prometheusUrl` | string |
| **[cluster]** `/provisioning/backups/allowedCIDR` | string |
| **[cluster]** `/provisioning/backups/bucket` | string |
| **[cluster]** `/provisioning/backups/caSecret` | string |
| **[cluster]** `/provisioning/backups/enabled` | boolean |
| **[cluster]** `/provisioning/backups/endpoint` | string |
| **[cluster]** `/provisioning/backups/existingSecret` | string |
| **[cluster]** `/provisioning/backups/importDatabaseSize` | string |
| **[cluster]** `/provisioning/backups/importMaxExpandedBytes` | integer |
| **[cluster]** `/provisioning/backups/importMaxUploadBytes` | integer |
| **[cluster]** `/provisioning/backups/importScratchSize` | string |
| **[cluster]** `/provisioning/backups/importTimeoutSeconds` | integer |
| **[cluster]** `/provisioning/backups/prefix` | string |
| **[cluster]** `/provisioning/backups/region` | string |
| **[cluster]** `/provisioning/backups/schedule` | string |
| **[cluster]** `/provisioning/backups/scratchSize` | string |
| **[cluster]** `/provisioning/backups/sftp/allowProduction` | boolean |
| **[cluster]** `/provisioning/backups/sftp/allowedProductionEnvironments/[]` | string |
| **[cluster]** `/provisioning/backups/sftp/apiUrl` | string |
| **[cluster]** `/provisioning/backups/sftp/caSecret` | string |
| **[cluster]** `/provisioning/backups/sftp/enabled` | boolean |
| **[cluster]** `/provisioning/backups/sftp/host` | string |
| **[cluster]** `/provisioning/backups/sftp/hostFingerprint` | string |
| **[cluster]** `/provisioning/backups/sftp/importDatabaseSize` | string |
| **[cluster]** `/provisioning/backups/sftp/importMaxExpandedBytes` | integer |
| **[cluster]** `/provisioning/backups/sftp/importScratchSize` | string |
| **[cluster]** `/provisioning/backups/sftp/maxUploadBytes` | integer |
| **[cluster]** `/provisioning/backups/sftp/port` | integer |
| **[cluster]** `/provisioning/backups/sftp/projectAccess` | boolean |
| **[cluster]** `/provisioning/backups/sftp/tokenSecret` | string |
| **[cluster]** `/provisioning/backups/timeoutSeconds` | integer |
| **[cluster]** `/provisioning/baseDomain` | string |
| **[cluster]** `/provisioning/branchDeletion/reconcileMissing` | boolean |
| **[cluster]** `/provisioning/buildBackupSize` | string |
| **[cluster]** `/provisioning/buildSourceArchiveMaxMiB` | integer |
| **[cluster]** `/provisioning/buildTestDatabaseSize` | string |
| **[cluster]** `/provisioning/buildTimeoutSeconds` | integer |
| **[cluster]** `/provisioning/buildsEnabled` | boolean |
| **[cluster]** `/provisioning/checkLocalCapacity` | boolean |
| **[cluster]** `/provisioning/cloudflareDns/address` | string |
| **[cluster]** `/provisioning/cloudflareDns/existingSecret` | string |
| **[cluster]** `/provisioning/cloudflareDns/zoneId` | string |
| **[cluster]** `/provisioning/connectTicketVersion` | integer |
| **[cluster]** `/provisioning/databaseInstances` | integer |
| **[cluster]** `/provisioning/existingSecret` | string |
| **[cluster]** `/provisioning/gatewayDataPlaneNamespace` | string |
| **[cluster]** `/provisioning/gatewayName` | string |
| **[cluster]** `/provisioning/gatewayNamespace` | string |
| **[cluster]** `/provisioning/httpsListener` | string |
| **[cluster]** `/provisioning/legacyProjectStorageClass` | string |
| **[cluster]** `/provisioning/localVolumeRecycling/enabled` | boolean |
| **[cluster]** `/provisioning/localVolumeRecycling/nodes/[]` | string |
| **[cluster]** `/provisioning/localVolumeRecycling/rootPath` | string |
| **[cluster]** `/provisioning/namespace` | string |
| **[cluster]** `/provisioning/nginxImage` | string |
| **[cluster]** `/provisioning/odooImage` | string |
| **[cluster]** `/provisioning/odooReleases/[]/addonsPath` | string |
| **[cluster]** `/provisioning/odooReleases/[]/edition` | string |
| **[cluster]** `/provisioning/odooReleases/[]/id` | string |
| **[cluster]** `/provisioning/odooReleases/[]/image` | string |
| **[cluster]** `/provisioning/odooReleases/[]/imagePullSecret` | string |
| **[cluster]** `/provisioning/odooReleases/[]/platformModulesInImage` | boolean |
| **[cluster]** `/provisioning/odooReleases/[]/version` | string |
| **[cluster]** `/provisioning/postgresImage` | string |
| **[cluster]** `/provisioning/projectCapacity/enabled` | boolean |
| **[cluster]** `/provisioning/projectCapacity/environmentCpu` | string |
| **[cluster]** `/provisioning/proxy/envoyPolicy` | boolean |
| **[cluster]** `/provisioning/proxy/maxUploadMiB` | integer |
| **[cluster]** `/provisioning/proxy/mode` | string |
| **[cluster]** `/provisioning/proxy/redirectHTTP` | boolean |
| **[cluster]** `/provisioning/proxy/trustedProxyCIDRs/[]` | string |
| **[cluster]** `/provisioning/reservedNames/[]` | string |
| **[cluster]** `/provisioning/scopedJobDatabaseEgress` | boolean |
| **[cluster]** `/provisioning/shellEnabled` | boolean |
| **[cluster]** `/provisioning/stagingCapacity/buildBackupSize` | string |
| **[cluster]** `/provisioning/stagingCapacity/diskMountpoint` | string |
| **[cluster]** `/provisioning/stagingCapacity/diskReserve` | string |
| **[cluster]** `/provisioning/stagingCapacity/enabled` | boolean |
| **[cluster]** `/provisioning/stagingCapacity/environmentCpu` | string |
| **[cluster]** `/provisioning/stagingCapacity/environmentMemory` | string |
| **[cluster]** `/provisioning/stagingCapacity/maxPerProject` | integer |
| **[cluster]** `/provisioning/stagingCapacity/maxTotal` | integer |
| **[cluster]** `/provisioning/stagingCapacity/memoryReserve` | string |
| **[cluster]** `/provisioning/stagingCapacity/operatorDeployment` | string |
| **[cluster]** `/provisioning/stagingCapacity/operatorNamespace` | string |
| **[cluster]** `/provisioning/stagingCapacity/storageClass` | string |
| **[cluster]** `/provisioning/stagingCapacity/storageSize` | string |
| **[cluster]** `/provisioning/storageClass` | string |
| **[cluster]** `/provisioning/storageSize` | string |
| **[cluster]** `/stateName` | string |
| **[cluster]** `/workloadDeployment` | string |
| **[cluster]** `/workloadNamespace` | string |

</details>

## Runtime precedence and dynamic settings

| Setting path | Default, precedence and behavior |
| --- | --- |
| Chart overlay order | **[code]** `scripts/check.sh` lints using `values-hmlab.yaml`, then `values-hmlab-github.yaml`, then `values-hmlab-capacity.yaml`. Later overlays can override earlier keys for that invocation. The catalog and platform-module overlays are separate reviewed deployment inputs. The stored release overrides above are the live source for what was passed to Helm. Evidence — `c59af69:scripts/check.sh`, `c59af69:docs/CHECKPOINT.md` catalog and platform-module sections, [configuration commands](#configuration-evidence-commands). |
| Portal `github.json` and `defaults.json` | **[code]** Chart merges configured `github` settings with portal origin/state name and Gateway defaults inside `github.provisioning`. `defaults.json` combines the base domain and `postgres` configuration. `PORTAL_CATALOG_HOST` selects PostgreSQL-backed catalog access and otherwise the server uses the Kubernetes request path. Evidence — `c59af69:chart/templates/setup.yaml` lines 93–100, `c59af69:chart/app/server.mjs` lines 102–110. |
| GitHub sign-in credentials | **[code]** `GITHUB_LOGIN_CLIENT_ID` and `GITHUB_LOGIN_CLIENT_SECRET` take precedence over `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The GitHub App build/webhook credentials are passed separately. Evidence — `c59af69:chart/app/server.mjs` credentials block, `c59af69:chart/templates/setup.yaml`. |
| `MANAGED_SAAS_RELEASES.<project-uid>` | **[code]** Empty object fallback. Legacy releases are keyed by project UUID. The validated fields are `package`, `repository`, `revision`, `seedSha256`, `seedSecrets`, `odooRelease`, `image`. `seedSecrets` contains distinct Secret names only. Repository-backed package mappings instead pin `repository`, `repositoryId`, `revision`, `odooRelease`, `image` and bootstrap module and are read through the catalog. Managed API authorization needs the dedicated token and portal catalog. Evidence — `c59af69:chart/app/managed-saas.mjs`, `c59af69:chart/app/saas-packages.mjs`, `c59af69:chart/app/server.mjs`. |
| Managed SaaS sizing defaults and order snapshot | **[code]** The deployed fallback at `c59af69` is DB/backup 2 GiB each, 10 days retention, Odoo 1000m/1024 MiB and PostgreSQL 2000m/1024 MiB. `saasSizingDefaults` from the catalog overrides the fallback. A new reservation stores a snapshot in the project record. The later Git fallback `f12bd22` uses PostgreSQL 1000m. **[cluster]** All seven observed SaaS CNPG specifications had the 1000m limit and 500m request. Evidence — `c59af69:chart/app/saas-sizing.mjs`, `c59af69:chart/app/github.mjs` sizing handlers, `git diff c59af69..f12bd22 -- chart/app/saas-sizing.mjs`, [CNPG resource query](03-infrastructure-inventory.md#i2-storage). |
| SaaS sizing fields | **[code]** `databaseGiB` and `backupGiB` 2–1024, `odooCpuMillis` 250–16000, `odooMemoryMiB` 512–65536, `postgresCpuMillis` 500–16000, `postgresMemoryMiB` 1024–65536. **[code, after PR for removing SaaS retention]** `retentionDays` was removed; SaaS backups use the shared GFS policy and a stored value is ignored. A volume above 2 GiB can select a configured `legacyProjectStorageClass`. Evidence — `c59af69:chart/app/saas-sizing.mjs`. |
| Store preview and request gate | **[code]** `STORE_PREVIEW` activates on string `true`. Unset `STORE_ACCEPT_REQUESTS` defaults to the inverse of preview. A set value accepts only `true`. Managed approval can be restricted by `STORE_MANAGED_TEST_EMAIL`; the older pilot path uses `STORE_PILOT_EMAIL`. Evidence — `3579f14:store/server/app.mjs` lines 20–30. |
| Store provider selection | **[code]** `HMLAB_MANAGED_API_URL` and token enable the managed client, `HMLAB_STORE_API_URL` and token enable the legacy client, and package resolution prefers the managed client before a separately configured package reader. Later instance calls use `managed-` identity to select the original provider. Evidence — `3579f14:store/server/hmlab.mjs`, `3579f14:store/server/jobs.mjs`. |
| UI and SFTP runtime | **[code]** UI process fallback is `PREVIEW_ROOT=chart/runtime`, `PORT=4174`, `BIND=127.0.0.1`, and `LIVE_UI` enables exact live pages only on string `true`. The SFTP process requires the mount paths for host key and TLS material, takes `GATEWAY_TOKEN`, `STAGING_CAPACITY_BYTES` and `REQUIRE_CLIENT_IPS`, and listens on 2222/9443. Evidence — `c59af69:ui-preview/server.mjs`, `c59af69:ui-preview/chart/templates/preview.yaml`, `c59af69:sftp-gateway/main.mjs`, `c59af69:sftp-gateway/chart/templates/gateway.yaml`. |

## Configuration evidence commands

**[cluster]** Read-only commands ran on `k8s-cp01`. The comparison parsed stdout in memory and returned key paths and types only. The equivalents below return only release identifiers or paths.

```sh
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf list -A -o json | jq '.[] | {name,namespace,revision}'
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf get values RELEASE -n NAMESPACE --revision REVISION -o json | jq '[paths] | unique'
sudo -n helm --kubeconfig /etc/kubernetes/admin.conf get values RELEASE -n NAMESPACE --revision REVISION --all -o json | jq '[paths] | unique'
sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf -n hmlab-platform get configmap platform-setup-app -o json | jq '.data | {github:(."github.json" | fromjson | [paths]), defaults:(."defaults.json" | fromjson | [paths])}'
```

## Unverified

- **[assumed]** The inventories cover deployed Helm and portal JSON leaves and static environment references. Arbitrary runtime catalog keys, host settings, alternative profiles, computed environment names and any per-tenant overrides beyond the documented shapes may need targeted tracing. Evidence — [runtime precedence](#runtime-precedence-and-dynamic-settings), `c59af69:chart/app/project-catalog.mjs`.
- **[assumed]** Exact overlay filenames used for each installed release, every live value, and historical override changes were not reconstructed. Evidence — [configuration commands](#configuration-evidence-commands) list current override keys and effective key types, and [drift](03-infrastructure-inventory.md#drift) records observed runtime differences.
