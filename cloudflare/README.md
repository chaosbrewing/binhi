# BINHI on Cloudflare

The same BINHI image as everywhere else, with Cloudflare in front:

```
visitor -> Cloudflare (address, TLS) -> Worker (src/index.ts) -> one BINHI container -> PostgreSQL elsewhere
```

Cloudflare has no PostgreSQL of its own, and a container's disk is wiped whenever it stops. BINHI keeps
everything in PostgreSQL, so the database lives with a PostgreSQL provider and nothing is kept on the
container's disk. `compose.yaml` at the repository root remains the other supported way to run BINHI.

## What is here

| File | Purpose |
|---|---|
| `src/index.ts` | The Worker and the Durable Object that starts the container and forwards requests |
| `src/forward.ts` | The parts with no Cloudflare dependency; tested by `tests/unit/cloudflare-forward.test.ts` |
| `wrangler.jsonc` | Settings. No secret values. No public address until one is approved |
| `rehearse.sh` | Local rehearsal on made-up data; needs no Cloudflare account |
| `.dev.vars.example` | Shape of the local-only settings file |

## Rules this setup enforces

- One container instance. BINHI's sign-in rate limiter lives in the process's memory.
- BINHI trusts exactly one proxy hop. The Worker reports the visitor's address from `CF-Connecting-IP` and
  discards any `X-Forwarded-For` the visitor sent.
- The app never changes the database schema by itself. Migrations are a separate, deliberate command:
  `node dist/server/db/migrate.js --confirm-production`, run against the database from a trusted machine.
- Secrets (`BINHI_DATABASE_URL`, `BINHI_SESSION_SECRET`) are Worker secrets, passed to the container when it
  starts. They are not in the image, this folder, or any log. When moving an existing BINHI, carry its
  session secret over; do not make a new one.
- The four feature switches are passed through as written in `wrangler.jsonc`, all `false`.
- The container has outbound internet access, because a PostgreSQL connection is not HTTP and cannot be
  routed through Cloudflare's outbound intercepts.

## Rehearse locally

```
cloudflare/rehearse.sh
```

It builds the image (or takes `BINHI_IMAGE`), starts a throwaway PostgreSQL, applies the schema on purpose,
runs the Worker in Cloudflare's local runtime, and checks start-up, the smoke test, sign-up, publishing, the
sign-in limit against a forged address, and recovery after the container is destroyed. Evidence goes to
`deploy/out/cloudflare/` (ignored by Git). Everything is removed afterwards unless `KEEP=1`.

The rehearsal proves the routing file and the image work together. It proves nothing about Cloudflare's own
network: where the container is placed, how long a cold start takes there, or the database provider.

## Not done here, and needing their own approval

Creating anything in a Cloudflare account, the paid plan, the database, setting secrets, `wrangler deploy`,
and the DNS record. The `routes` entry in `wrangler.jsonc` stays commented out until the DNS change is approved.

## Known limits (read from Cloudflare's documentation, December 2026)

- The container settings style used here (`scheduling_policy: durable_object`) is labelled public beta; the
  older style is deprecated.
- With it, the container cannot be pinned to a region. Cloudflare chooses where it runs, and may choose
  again after a stop.
- The development tool (`wrangler`) currently reports a high-severity advisory in its own `ws` dependency.
  It is used on a developer machine only and is not part of what runs in production.
