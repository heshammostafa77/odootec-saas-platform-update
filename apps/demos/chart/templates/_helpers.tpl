{{- define "odootec-demos.databaseEnv" -}}
- {name: PG_CA_PATH, value: /database-ca/ca.crt}
{{- with .Values.cnpgCluster }}
{{- $secret := printf "%s-app" . }}
{{- range $env, $key := dict "PGHOST" "host" "PGPORT" "port" "PGDATABASE" "dbname" "PGUSER" "username" "PGPASSWORD" "password" }}
- name: {{ $env }}
  valueFrom:
    secretKeyRef: {name: {{ $secret | quote }}, key: {{ $key | quote }}}
{{- end }}
{{- end }}
{{- end }}

{{- define "odootec-demos.databaseEnvFrom" -}}
{{- if not .Values.cnpgCluster }}
- secretRef: {name: {{ required "Set databaseSecret or cnpgCluster" .Values.databaseSecret | quote }}}
{{- end }}
{{- end }}

{{- define "odootec-demos.databaseVolume" -}}
- name: database-ca
  secret:
    secretName: {{ if .Values.cnpgCluster }}{{ printf "%s-ca" .Values.cnpgCluster | quote }}{{ else }}{{ required "Set databaseCaSecret" .Values.databaseCaSecret | quote }}{{ end }}
    items: [{key: ca.crt, path: ca.crt}]
{{- end }}

{{- define "odootec-demos.podSecurity" -}}
automountServiceAccountToken: false
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
  seccompProfile: {type: RuntimeDefault}
{{- with .Values.imagePullSecret }}
imagePullSecrets: [{name: {{ . | quote }}}]
{{- end }}
{{- end }}

{{- define "odootec-demos.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: {drop: ["ALL"]}
{{- end }}
