# ERPUnity dev mail server

The isolated `hmlab-dotnet-dev` cluster hosts Postfix and Dovecot in
`erpunity-mailserver` on worker VM 131. The mailbox is
`demos@notify.dev.erpunity.com` and receives mail for
`postmaster@notify.dev.erpunity.com`. Its 10 GiB local-path PVC holds
mail, configuration, queue state and logs.

## Deployment inputs

- Import Docker Mailserver v17.0.0 for Linux amd64 from
  `ghcr.io/docker-mailserver/docker-mailserver@sha256:8add80f6ddfb131104673cd9f653b8724637bab9b5b3eb911d8f5993c60241a3`
  into the isolated worker as `localhost/erpunity-mailserver:lab-v1`.
  The init container reuses the pilot's cached PostgreSQL 17.12 image.
- In the isolated namespace, create `mailserver-tls` as a TLS Secret
  for `mail.notify.dev.erpunity.com` and `mailbox-bootstrap` with
  `postfix-accounts.cf` and `postfix-virtual.cf`. Seed the account with
  a SHA512-CRYPT hash and the postmaster alias. Store the matching
  submission credentials privately in `demos-mail-runtime` with keys
  `username` and `password`. After bootstrap, Dovecot uses the account
  file on the PVC. A Secret update alone does not rotate the password.
- Create the `brevo-smtp` Secret with the Brevo SMTP login and key in
  the `username` and `password` fields. Apply `mailserver.yaml` on the
  isolated context. Install
  `user-patches.sh` as an executable in the persistent mail configuration
  directory and restart the StatefulSet before applying `inbound.yaml`.
  This adds a PROXY v1 listener distinct from private SMTP.
- On hmlab2, install the Python relay under `/usr/local/libexec/` and
  the unit under `/etc/systemd/system/`. FortiGate policy 22
  (`WAN-to-ERPUNITY-Mail`) forwards TCP 25 on `41.32.30.27` to
  `10.0.0.70:10025` and preserves the source IP. The relay forwards
  through the isolated bridge to VM 131's NodePort 31225 and passes the
  public client address to Postfix. Submission and IMAPS stay private.

## DNS and verification

- `mail.notify.dev.erpunity.com` is a DNS-only A record for `41.32.30.27`.
  `notify.dev.erpunity.com` has an MX pointing there at priority 10.
  The Docker Mailserver public DKIM key is at
  `mail._domainkey.notify.dev.erpunity.com`.
- Private tests covered authenticated STARTTLS on 587, local SMTP
  delivery, IMAPS retrieval, rejection of unauthenticated external
  relay and STARTTLS through the PROXY listener. Independent TCP checks
  from Germany and the Netherlands reached the public port before MX
  publication. Postfix logged the public client addresses.
- The Let's Encrypt certificate expires March 12, 2027. Renewal is
  manual. Renew by DNS-01, update `mailserver-tls` and restart the
  StatefulSet, then verify the served certificate again.
- Brevo authenticated `notify.dev.erpunity.com`. The mail pod reached
  Brevo over certificate-verified STARTTLS and returned SMTP AUTH 235.
  Postfix requires TLS and validates the upstream relay hostname. Its
  root-only SASL map is generated at startup from the mounted Secret.
  Restart the StatefulSet after rotating that Secret.
- Apply `brevo-egress.yaml` only to the isolated cluster. On hmlab2,
  install and enable `erpunity-brevo-egress.service` and allow only
  `172.31.250.3 → 172.31.250.1:1587/TCP` on `vmbr130` in the
  `private_input` chain of `/etc/hmlab-dotnet-lab.nft`, before the
  bridge drop. The service passes TLS through to Brevo on TCP 587.
  Keep general IP forwarding disabled.
- Keep public Demos registration disabled until external delivery and
  the portal verification flow pass.

To stop public inbound, disable only `WAN-to-ERPUNITY-Mail` and manage
the exact lab MX separately. Keep the StatefulSet PVC and existing
HTTPS and HMLAB rules in place.
