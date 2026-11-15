ARG BASE_IMAGE=docker.io/library/odoo:20.0-20261102
FROM ${BASE_IMAGE}
ARG ODOO_VERSION
ARG ENTERPRISE_COMMIT
ARG THEMES_COMMIT
LABEL org.opencontainers.image.title="HMLAB Odoo Enterprise" \
      org.opencontainers.image.version="${ODOO_VERSION}" \
      io.hmlab.enterprise.commit="${ENTERPRISE_COMMIT}" \
      io.hmlab.themes.commit="${THEMES_COMMIT}"
USER root
COPY --chown=odoo:odoo enterprise/ /opt/odoo/enterprise/
COPY --chown=odoo:odoo themes/ /opt/odoo/themes/
RUN sed -i 's|^addons_path[[:space:]]*=.*|addons_path = /opt/odoo/enterprise,/opt/odoo/themes,/mnt/extra-addons|' /etc/odoo/odoo.conf
USER odoo
