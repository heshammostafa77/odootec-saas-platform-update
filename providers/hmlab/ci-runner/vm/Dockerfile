# GitHub Actions runner for the HMLAB CI VMs. Rebuilt daily by hmlab-ci-refresh with --pull,
# so the runner stays within GitHub's supported versions. Adds what ubuntu-latest provides
# and the workflows rely on: git (full-history checkout for gitleaks), Python, psql, unzip/zstd.
FROM ghcr.io/actions/actions-runner:latest
USER root
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates curl git jq unzip zstd xz-utils python3 python3-venv python3-pip postgresql-client \
 && rm -rf /var/lib/apt/lists/*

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
