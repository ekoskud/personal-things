# Hub image: Caddy (pinned by version and multi-arch index digest) with the Caddyfile and the
# static hub baked in, so every release is one immutable, rollback-able image.
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

# Caddy keeps no state here (TLS ends at Cloudflare, admin API off); point its storage at the
# tmpfs so the root filesystem can stay read-only.
ENV XDG_CONFIG_HOME=/tmp/caddy/config \
    XDG_DATA_HOME=/tmp/caddy/data

COPY Caddyfile /etc/caddy/Caddyfile
COPY public /srv/hub

# Unprivileged: listens on :8080, so no capabilities are needed.
USER 65534:65534
EXPOSE 8080
