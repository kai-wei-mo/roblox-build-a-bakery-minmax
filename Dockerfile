# uid 101 on :8080
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY index.html app.css app.js robots.txt /usr/share/nginx/html/
COPY data/ /usr/share/nginx/html/data/
COPY assets/ /usr/share/nginx/html/assets/

ARG APP_VERSION=dev

USER root
RUN set -eu; \
  ver="${APP_VERSION#v}"; \
  if printf '%s' "$ver" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-.+)?$'; then \
    sed -i -e "s#id=\"ver\">dev<#id=\"ver\">v${ver}<#" -e "s#?v=dev\"#?v=${ver}\"#g" /usr/share/nginx/html/index.html; \
  fi

USER 101
EXPOSE 8080
