# ERPUnity outbound SMTP relay

This candidate runs Postfix in the isolated ERPUnity K3s cluster on
`hmlab-dotnet-w01` (VM 131). It is an outbound submission relay for Demos
verification email. The lab API submits to
`postfix.erpunity-mail.svc.cluster.local:2525` over STARTTLS. The only
permitted submitting pod is the HTTPS .NET Demos API. The service is
ClusterIP and no public SMTP listener is required.

Postfix queues accepted messages on a local-path PVC. It authenticates to
an upstream SMTP service with certificate hostname validation. A dedicated
host-side TCP relay can connect the isolated worker to the provider on
TCP 587 without a default public route in the cluster. The manifest maps
the provider name to the private bridge address for TCP transport and
preserves the provider hostname for TLS validation. Scope both ends of
that bridge relay to the isolated worker and the selected SMTP provider.

## Build and render

```sh
docker build --platform linux/amd64 --tag localhost/erpunity-postfix:relay-v1 \
  experiments/demos-dotnet/kubernetes/consultant/mail-relay

python3 -B experiments/demos-dotnet/kubernetes/consultant/mail-relay/render.py \
  --upstream "$ERPUNITY_SMTP_HOST" --sender "$ERPUNITY_FROM"
```

The render defaults to zero replicas and contains no keys or credentials.
Apply resources only to the isolated cluster after checking the context
and node names. Before starting the relay configure its two Secrets in
`erpunity-mail`.

| Secret | Required files |
| --- | --- |
| `postfix-smtp-tls` | `tls.crt` and `tls.key` for `postfix.erpunity-mail.svc.cluster.local` |
| `postfix-upstream` | `sasl_passwd`, with a key matching `[provider-hostname]:1587` and the provider SMTP credentials |

Trust the internal submission CA in the Demos API. Configure the
approved sender address and confirm that the isolated host relay reaches
only the authenticated provider. Verify the sender domain in the
provider dashboard and publish its exact authentication records on the
approved ERPUnity sender subdomain. Activate registration only after an
authorized end-to-end message reaches an external inbox.

The existing FortiGate VIP for `41.32.30.27` forwards HTTPS for ERPUnity
Demos. Ethernet routing, the FortiGate configuration and DNS were
unchanged while preparing this candidate. The spare address did not
resolve to a PTR from the laptop, and the isolated worker could not
resolve public hosts with its current network configuration.

Direct delivery is a separate design. It needs a dedicated outbound source
address, an ISP-managed PTR that matches the SMTP name, forward DNS, working
outbound TCP 25, and sender authentication. See
[Gmail sender guidelines](https://support.google.com/a/answer/81126) and
[Postfix TLS documentation](https://www.postfix.org/TLS_README.html).
