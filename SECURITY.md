# Security

## Reporting a vulnerability

Report suspected vulnerabilities privately to the maintainers rather than in a public issue. Include steps to reproduce and the affected version or commit.

## How the platform is built

- Tenant isolation is enforced in Postgres with row-level security. The API reads with the caller's own token, so the same policies apply. `tests/stack/rls-isolation.mjs` checks isolation, roles, two-factor rules, SSO, invitations and data deletion against a running stack on every CI run.
- Connectors use read-only vendor scopes. Their credentials are encrypted with AES-256-GCM (`CONNECTOR_KEY`) and never returned to the browser.
- Sign-in: invitations or SAML SSO only (self sign-up is closed), optional or organisation-enforced TOTP two-factor, and a per-address rate limit on sign-in.
- Secrets live in `deploy/.env`, which is never committed. CI runs a secret scan (gitleaks) and a dependency audit.

This file describes design choices. It is not a certification or an audit result. No third-party certification or penetration test has been completed yet.
