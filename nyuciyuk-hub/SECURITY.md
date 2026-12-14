# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems in the NyuciYuk suite (this deployment or the
Balance Sheet, Kartu Kredit Tracker and Garasi apps). Report them privately to the repository owner
through GitHub's **Report a vulnerability** (Security → Advisories) on
[ekoskud/personal-things](https://github.com/ekoskud/personal-things/security/advisories/new), or on the
affected app's repository. Include what you found, how to reproduce it and the impact you expect. You
will get an acknowledgement within a few days; fixes are released as described in `docs/RELEASING.md`
and credited in `CHANGELOG.md` if you wish.

## Supported versions

Only the release currently deployed at https://my.nyuciyuk.id (the latest entry in `CHANGELOG.md`)
receives fixes.

## Secret handling

- Nothing secret is committed. `.env.<env>` files live only on the hosts (`.gitignore` excludes every
  `.env*` except `*.example`); the examples contain no secrets. The suite currently needs no API keys or
  passwords in configuration: PINs are chosen in the apps and stored hashed (bcrypt / scrypt) in their
  databases.
- Do not print `.env.*` files, database contents or backups in tickets, chats or CI logs. Scripts never
  echo configuration values beyond hostnames and ports.
- Backups contain all personal data. They are written with mode 600 in a 700 directory; copy them only to
  machines you control, and encrypt them if they leave those machines.
- CI uses only the default read-only `GITHUB_TOKEN` (`permissions: contents: read`), checks out without
  persisting credentials, and pins third-party actions by commit SHA.
- If a secret or a backup leaks: rotate the secret (or reset the affected PINs, see `docs/RUNBOOK.md`,
  which signs out all devices), check Cloudflare and container logs for misuse, and note it in the
  incident record.

## Hardening in place

TLS at Cloudflare; no service listens on a public interface; strict CSP and security headers on the hub;
per-app host allowlists and CSRF checks; containers with read-only root filesystems, no capabilities,
no-new-privileges and resource limits; apps on an internal network without internet access. Details:
`docs/ARCHITECTURE.md`.
