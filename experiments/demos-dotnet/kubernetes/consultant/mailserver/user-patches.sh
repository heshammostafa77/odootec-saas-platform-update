#!/bin/bash
set -euo pipefail

if ! postconf -M | grep -q '^12525[[:space:]]'; then
  postconf -Mf smtp/inet | sed 's/^smtp[[:space:]]/12525 /' >> /etc/postfix/master.cf
fi
postconf -P 12525/inet/postscreen_upstream_proxy_protocol=haproxy
postconf -P 12525/inet/syslog_name=postfix/erpunity-inbound
postconf 'postscreen_cache_map = proxy:btree:$data_directory/postscreen_cache'

# Keep the credential on the Secret mount and the generated map inside the pod.
relay='[smtp-relay.brevo.com]:1587'
username=$(cat /brevo-smtp/username)
password=$(cat /brevo-smtp/password)
if [[ ! $username =~ ^[[:graph:]]+$ || $username == *:* || ! $password =~ ^[[:graph:]]+$ ]]; then
  printf 'Invalid Brevo SMTP credential format\n' >&2
  exit 1
fi

umask 077
map=/etc/postfix/erpunity_sasl_passwd
printf '%s %s:%s\n' "$relay" "$username" "$password" > "$map"
unset username password
postmap "hash:$map"
rm -f "$map"

postconf -e \
  "relayhost = $relay" \
  'smtp_host_lookup = native' \
  'smtp_tls_security_level = secure' \
  'smtp_tls_secure_cert_match = nexthop' \
  'smtp_sasl_auth_enable = yes' \
  'smtp_sasl_security_options = noanonymous' \
  'smtp_sasl_tls_security_options = noanonymous' \
  "smtp_sasl_password_maps = hash:$map"
