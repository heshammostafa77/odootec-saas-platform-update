{{- define "odootec-billing.databaseEnv" -}}
- {name: PG_CA_PATH, value: /database-ca/ca.crt}
{{- $secret := printf "%s-app" (required "Set cnpgCluster" .Values.cnpgCluster) }}
{{- range $env, $key := dict "PGHOST" "host" "PGPORT" "port" "PGDATABASE" "dbname" "PGUSER" "username" "PGPASSWORD" "password" }}
- name: {{ $env }}
  valueFrom:
    secretKeyRef: {name: {{ $secret | quote }}, key: {{ $key | quote }}}
{{- end }}
{{- end }}

{{- define "odootec-billing.databaseVolume" -}}
- name: database-ca
  secret:
    secretName: {{ printf "%s-ca" .Values.cnpgCluster | quote }}
    items: [{key: ca.crt, path: ca.crt}]
{{- end }}

{{- define "odootec-billing.podSecurity" -}}
automountServiceAccountToken: false
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
  seccompProfile: {type: RuntimeDefault}
{{- with .Values.imagePullSecret }}
imagePullSecrets: [{name: {{ . | quote }}}]
{{- end }}
{{- end }}

{{- define "odootec-billing.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: {drop: ["ALL"]}
{{- end }}
