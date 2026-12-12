#!/bin/bash
set -euo pipefail

if ! postconf -M | grep -q '^12525[[:space:]]'; then
  postconf -Mf smtp/inet | sed 's/^smtp[[:space:]]/12525 /' >> /etc/postfix/master.cf
fi
postconf -P 12525/inet/postscreen_upstream_proxy_protocol=haproxy
postconf -P 12525/inet/syslog_name=postfix/erpunity-inbound
postconf 'postscreen_cache_map = proxy:btree:$data_directory/postscreen_cache'
