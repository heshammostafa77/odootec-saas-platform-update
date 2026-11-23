# GitHub Actions runner for the HMLAB CI VMs. Rebuilt daily by hmlab-ci-refresh with --pull,
# so the runner stays within GitHub's supported versions. Adds what ubuntu-latest provides
# and the workflows rely on: git (full-history checkout for gitleaks), Python, psql, unzip/zstd.
FROM ghcr.io/actions/actions-runner:latest
USER root
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates curl git jq unzip zstd xz-utils python3 python3-venv python3-pip postgresql-client \
 && rm -rf /var/lib/apt/lists/*

# git with a stall watchdog (git-watchdog): a fetch whose connection stalls is stopped after 60 s
# of no activity instead of libcurl's 300-second connect timeout, so actions/checkout retries.
# actions/checkout runs /usr/bin/git by path, so the watchdog takes that name.
COPY --chmod=0755 git-watchdog /usr/local/lib/hmlab/git-watchdog
RUN mv /usr/bin/git /usr/bin/git.hmlab-real \
 && ln -s /usr/local/lib/hmlab/git-watchdog /usr/bin/git && git --version

# Trivy for the image scans: on these runners the workflows skip setup-trivy, which clones
# Trivy's repository from GitHub on every job. Checked against the release checksums. Keep
# TRIVY_VERSION at the version the pinned aquasecurity/trivy-action installs.
ARG TRIVY_VERSION=0.70.0
RUN set -eu; cd /tmp; f="trivy_${TRIVY_VERSION}_Linux-64bit.tar.gz"; \
    u="https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}"; \
    curl -fsSLO "$u/$f" \
 && curl -fsSL "$u/trivy_${TRIVY_VERSION}_checksums.txt" | grep " $f\$" | sha256sum -c - \
 && tar -xzf "$f" -C /usr/local/bin trivy && rm -f "$f" && trivy --version

# gitleaks for the guard job's secret scan (ci.yml), which otherwise downloads it from GitHub
# releases on every run: on 2026-11-23 that took 4-6 minutes several times and once stalled a job
# into its 10-minute limit. Keep GITLEAKS_VERSION and GITLEAKS_SHA256 equal to ci.yml's (the
# runner test checks this); the workflow uses this copy only when the version matches.
ARG GITLEAKS_VERSION=8.30.1
ARG GITLEAKS_SHA256=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
RUN set -eu; cd /tmp; f="gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"; \
    curl -fsSLO "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/$f" \
 && echo "$GITLEAKS_SHA256  $f" | sha256sum -c - \
 && tar -xzf "$f" -C /usr/local/bin gitleaks && rm -f "$f" && gitleaks version

# Tool cache: the latest Node 24 and Python 3.12 (the versions ci.yml asks for), installed where
# setup-node and setup-python look first, so jobs do not download them over the HMLAB link.
# Node is checked against nodejs.org's SHASUMS256; Python comes from actions/python-versions,
# the same builds setup-python would download.
ENV AGENT_TOOLSDIRECTORY=/opt/hostedtoolcache RUNNER_TOOL_CACHE=/opt/hostedtoolcache
ARG NODE_MAJOR=24
ARG PYTHON_MINOR=3.12
RUN set -eu; mkdir -p /opt/hostedtoolcache; cd /tmp \
 && v=$(curl -fsSL https://nodejs.org/dist/index.json | jq -r --arg m "v${NODE_MAJOR}." '[.[] | select(.version | startswith($m))][0].version') \
 && f="node-$v-linux-x64.tar.xz" \
 && curl -fsSLO "https://nodejs.org/dist/$v/$f" && curl -fsSLO "https://nodejs.org/dist/$v/SHASUMS256.txt" \
 && grep " $f\$" SHASUMS256.txt | sha256sum -c - \
 && d="/opt/hostedtoolcache/node/${v#v}/x64" && mkdir -p "$d" && tar -xJf "$f" -C "$d" --strip-components=1 \
 && touch "$d.complete" && rm -f "$f" SHASUMS256.txt \
 && url=$(curl -fsSL https://raw.githubusercontent.com/actions/python-versions/main/versions-manifest.json \
      | jq -r --arg m "${PYTHON_MINOR}." '[.[] | select(.stable and (.version | startswith($m)))][0].files[] | select(.platform == "linux" and .platform_version == "24.04" and .arch == "x64") | .download_url') \
 && [ -n "$url" ] && mkdir py && curl -fsSL "$url" | tar -xz -C py \
 && (cd py && bash ./setup.sh) && rm -rf py \
 && chown -R runner:runner /opt/hostedtoolcache \
 && ls /opt/hostedtoolcache/node /opt/hostedtoolcache/Python
USER runner
