# scribe-cloud

The optional backend for [Scribe](../Scribe). Next.js on Vercel, Neon Postgres,
Cloudflare R2 for note bodies, OpenRouter for the hosted model.

Scribe works completely without this. Everything here exists only for people who
want synced storage or the hosted assistant.

## Why there is a server at all

The hosted model's API key cannot live in the desktop binary — anyone could pull
it out and spend the credit. So Plus AI proxies through `/api/ai/chat`, which
authenticates the account, meters the spend, and injects the key server-side. The
client never sees it.

The same logic applies to storage quota: object bytes are proxied rather than
handed out as presigned URLs, because a quota enforced on client-reported sizes is
not enforced at all. Notes are kilobytes; this costs nothing at note scale.

## Tiers

| | Free | Plus |
|---|---|---|
| synced storage | 500 MB | 20 GB |
| monthly model credit | — | $0.75 |
| hosted model | — | Scribe v1 (`qwen/qwen3.7-plus`) |

**Plus is granted by redemption code. Nothing here takes payment** — there is no
Stripe, no card, no checkout. Mint codes with the admin endpoint and hand them out.

## Credit metering

OpenRouter reports usage *after* a completion, so debiting afterwards would let an
account at $0.0001 still fire an expensive request. Instead:

1. Estimate the cost from prompt size + `max_tokens`, generously.
2. Refuse with `402` if the balance minus that estimate would go negative.
3. Write a `reserve` row, then call the model.
4. Write a `reconcile` row for the difference between reserved and actual.
5. On any failure, `refund` the whole reservation.

`max_tokens` is capped server-side at 1200. Verified: at $0.000129 remaining the
API returns 402 without calling the model.

## Endpoints

```
POST /api/auth/signup     {email, password}  -> {token, account}
POST /api/auth/login      {email, password}  -> {token, account}
GET  /api/account                            -> tier, storage, credits
POST /api/codes/redeem    {code}             -> upgrades to Plus
POST /api/ai/chat         {messages, note, agentic} -> {reply, edit, usage, credits}
GET  /api/notes                              -> manifest for sync
GET  /api/notes/:id                          -> {text, updatedAt}
PUT  /api/notes/:id       {text, baseUpdatedAt} -> 409 + server copy on conflict
DELETE /api/notes/:id                        -> tombstone
POST /api/admin/codes     {count, months}    -> mint codes (ADMIN_TOKEN)
```

Auth is a bearer token; only its SHA-256 digest is stored, so a database dump does
not hand over live sessions. CORS is open because the desktop client has no origin
worth allow-listing and no cookies are involved.

## Conflicts

`PUT /api/notes/:id` takes `baseUpdatedAt` — the version the client last saw. If
the server has moved on since then it returns **409 with the server's copy** and
changes nothing. The client is expected to keep both. Nothing is ever silently
merged or overwritten; sync-induced data loss is the most common complaint about
note apps and it comes from exactly this decision going the other way.

## Environment

Set on Vercel, never in the repo or the client:

```
DATABASE_URL           # from the Neon integration
OPENROUTER_API_KEY     # the Plus key
R2_ACCOUNT_ID
R2_BUCKET              # scribe-notes
R2_ACCESS_KEY_ID       # NOT SET YET — see below
R2_SECRET_ACCESS_KEY   # NOT SET YET — see below
ADMIN_TOKEN            # generated; needed to mint codes
```

## Access anywhere

`/` is a landing page (download + open your notes) and `/app` is a mobile-first web
client against the same API: sign in, list your synced notes, open one, edit with
autosave. Conflicts are surfaced, never resolved silently — a 409 shows a bar with
**Keep mine** / **Use the other one** and nothing is written until you pick.

Gating is one environment variable:

| `WEB_ACCESS_REQUIRES_PLUS` | effect |
|---|---|
| `true` | hosted behaviour — non-Plus accounts get an explanation and a pointer to self-hosting |
| unset | **self-hosted default: no tier check at all** |

That is deliberate. The paid part is the hosting, not the software — anyone can
clone this repo, point it at their own Postgres and bucket, leave the variable
unset, and run the identical web app for nothing. Point the desktop app at it via
Settings → Account → Server.

## Live

Production: **https://scribe-cloud-indol.vercel.app**

Vercel Authentication is off on this project — the desktop client has to reach the
API, and the API does its own bearer-token auth.

## Status

Working, verified against a live Neon database: signup, login, sessions, tiers,
code minting, redemption (including double-redeem rejection), quota reporting, the
AI proxy with note context and agentic tool calls, and credit
reserve / reconcile / refuse.

R2 works. Verified against production: write a note, read it back, list the
manifest, second write with a fresh base, **stale write rejected with 409 plus the
server's copy while the stored version stayed intact**, and delete freeing the
quota back to zero.

The desktop sync engine is built and verified end-to-end against this deployment,
including the two-device conflict case.

R2 credentials are set for **Production only**. Preview and Development lack them,
so `npm run dev` returns 503 from the notes endpoints unless you add them there
too.

## Local development

```
npm install
node scripts/migrate.mjs   # idempotent
npm run dev
```
