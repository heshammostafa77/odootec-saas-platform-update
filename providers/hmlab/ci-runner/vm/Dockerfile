# GitHub Actions runner for the HMLAB CI VM. Rebuilt daily by hmlab-ci-refresh with --pull,
# so the runner stays within GitHub's supported versions. Adds what ubuntu-latest provides
# and ci.yml relies on: git (full-history checkout for gitleaks), Python, psql, unzip/zstd.
FROM ghcr.io/actions/actions-runner:latest
USER root
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates curl git jq unzip zstd xz-utils python3 python3-venv python3-pip postgresql-client \
 && rm -rf /var/lib/apt/lists/*
USER runner
