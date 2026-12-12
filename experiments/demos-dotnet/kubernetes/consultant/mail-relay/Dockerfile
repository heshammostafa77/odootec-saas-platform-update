FROM alpine:3.23@sha256:644c1ad8fc45cc581ab1b5ea7ec1bebc9b037fd4801ad697ca124deb3f9c9332
RUN apk add --no-cache postfix ca-certificates cyrus-sasl cyrus-sasl-login \
    && newaliases \
    && mkdir -p /opt/postfix-spool \
    && cp -a /var/spool/postfix/. /opt/postfix-spool/
COPY start-postfix /usr/local/bin/start-postfix
ENTRYPOINT ["/usr/local/bin/start-postfix"]
