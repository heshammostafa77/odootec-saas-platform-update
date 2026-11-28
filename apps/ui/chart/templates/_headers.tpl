{{- define "hmlabPreview.hsts" -}}
{{- with .Values.gateway.hsts -}}
{{- /* The customer security report (4.1) and the public landing page promise HSTS for one year.
       A shorter value on any route downgrades the whole host, because browsers keep the latest header. */ -}}
{{- if lt (regexFind "max-age=[0-9]+" . | trimPrefix "max-age=" | atoi) 31536000 -}}
{{- fail "gateway.hsts must be at least max-age=31536000 (one year); see docs/reports/infrastructure-security" }}
{{- end -}}
filters:
  - type: ResponseHeaderModifier
    responseHeaderModifier:
      set:
        - name: Strict-Transport-Security
          value: {{ . | quote }}
{{- end -}}
{{- end -}}
