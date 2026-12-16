# Hub image: Caddy (pinned by version and multi-arch index digest) with the Caddyfile and the
# static hub baked in, so every release is one immutable, rollback-able image.
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS stamp
# Cache-bust: append ?v=<content hash> to the shell's CSS/JS URLs in index.html. Cloudflare's
# browser TTL overrides our no-cache on .js/.css, so a changed URL is the only reliable refresh.
COPY public /srv/hub
RUN cd /srv/hub && for f in styles.css theme.js i18n.js app.js; do \
      h=$(sha256sum "$f" | cut -c1-10); \
      sed -i "s#\"/$f\"#\"/$f?v=$h\"#" index.html; \
    done && grep -q 'app.js?v=' index.html
# Build id: a hash of the stamped index.html, so it changes exactly when the shell does. The page knows its own id from
# the meta tag and compares it with /version.json to offer an update.
RUN cd /srv/hub && b=$(sha256sum index.html | cut -c1-10) && \
    printf '{"build":"%s"}\n' "$b" > version.json && \
    sed -i "s#</head>#  <meta name=\"suite-build\" content=\"$b\">&#" index.html && \
    grep -q "<meta name=\"suite-build\" content=\"$b\">" index.html

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

# Caddy keeps no state here (TLS ends at Cloudflare, admin API off); point its storage at the
# tmpfs so the root filesystem can stay read-only.
ENV XDG_CONFIG_HOME=/tmp/caddy/config \
    XDG_DATA_HOME=/tmp/caddy/data

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=stamp /srv/hub /srv/hub

# Unprivileged: listens on :8080, so no capabilities are needed.
USER 65534:65534
EXPOSE 8080
