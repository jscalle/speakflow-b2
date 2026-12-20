# Security Policy

## Supported versions

Only the `main` branch and the latest production deployment receive security fixes.

## Reporting a vulnerability

Please do not open a public issue for security problems.

Use GitHub private vulnerability reporting: open the repository's **Security** tab and choose
**Report a vulnerability**. Include steps to reproduce, the affected endpoint or file, and the
expected impact. You will get an acknowledgement as soon as the maintainer can review it.

## Scope

In scope:

- Serverless endpoints under `api/`
- Access-key handling (client storage, request headers, server-side validation)
- Progress sync data (`/api/v2-state`) and its storage

Out of scope:

- Vulnerabilities in third-party platforms (Google Gemini, GitHub, Vercel)
- Denial-of-service through sheer request volume
- Issues that require a compromised device or browser

## Secrets

All secrets (API keys, access key, tokens) live only in Vercel environment variables. They are
never committed to this repository. `.env.example` contains placeholders only. If you find a
real credential in the repository or its history, please report it privately as described above.
