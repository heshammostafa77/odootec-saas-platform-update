# PostgreSQL client major and root filesystem are pinned independently of HMLAB.
FROM postgres:18.6-trixie@sha256:e3d24f6906d0760bf4da0dae872415391ededefad23fd471c47dc53b0ddf3c42
USER root
# Signed Debian snapshot freezes apt indexes/packages; validity expiry is expected
# for an archived Release. Signature verification stays enabled.
RUN rm -f /etc/apt/sources.list.d/* /etc/apt/sources.list && printf '%s\n' \
 'Types: deb' 'URIs: http://snapshot.debian.org/archive/debian/20261109T000000Z/' \
 'Suites: trixie trixie-updates' 'Components: main' \
 'Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg' 'Check-Valid-Until: no' \
 '' 'Types: deb' 'URIs: http://snapshot.debian.org/archive/debian-security/20261109T000000Z/' \
 'Suites: trixie-security' 'Components: main' \
 'Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg' 'Check-Valid-Until: no' \
 > /etc/apt/sources.list.d/debian.sources \
 && apt-get update -o APT::Update::Error-Mode=any && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
 && dpkg-query -W -f='${Package}=${Version}\n' > /usr/local/share/snapshot-packages.txt \
 && rm -rf /var/lib/apt/lists/*
COPY workers/requirements.lock.txt /opt/snapshot/requirements.lock.txt
RUN python3 -m venv /opt/snapshot/venv && /opt/snapshot/venv/bin/pip install --no-cache-dir --require-hashes -r /opt/snapshot/requirements.lock.txt
ENV PATH="/opt/snapshot/venv/bin:${PATH}" PYTHONDONTWRITEBYTECODE=1
COPY workers/build_snapshot.py workers/primary_guard.py /opt/snapshot/
USER postgres
ENTRYPOINT ["python3", "/opt/snapshot/build_snapshot.py"]
# Offline smoke is an actual Linux build step with networking disabled.
COPY workers/smoke.py /opt/snapshot/smoke.py
RUN --network=none python3 /opt/snapshot/smoke.py
