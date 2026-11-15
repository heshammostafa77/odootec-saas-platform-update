{{- define "hmlabPreview.hsts" -}}
{{- with .Values.gateway.hsts -}}
filters:
  - type: ResponseHeaderModifier
    responseHeaderModifier:
      set:
        - name: Strict-Transport-Security
          value: {{ . | quote }}
{{- end -}}
{{- end -}}
