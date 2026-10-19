# Bachs sandbox validation

How to prove the Bachs adapter against the real provider, and what the last run
found. This is the v1.0.0 gate from [the roadmap](roadmap/README.md), made
executable.

## What you need

| Thing | Where it comes from |
|---|---|
| `BACHS_SECRET_KEY` (`sk_sandbox_...`) | Bachs dashboard → Developers → API keys (sandbox) |
| `BACHS_WEBHOOK_SECRET` (`whsec_...`) | Created with a webhook endpoint (below). Shown **once** |
| A public HTTPS URL | `cloudflared tunnel --url http://localhost:8787`, `localtunnel`, or any deployed receiver |

The adapter routes `sk_sandbox_` keys to `sandbox-api.bachs.io` automatically
(`src/infrastructure/providers/bachs/bachs-connection.ts`), so a sandbox key can
never hit production.

Put the keys in `.env.local` (gitignored) so every command below picks them up:

```bash
BACHS_SECRET_KEY=sk_sandbox_...
BACHS_WEBHOOK_SECRET=whsec_...
```

## 1. Probe the contract

Answers the questions no published document settles. Cheap, read-mostly, and the
first thing to re-run after a Bachs release.

```bash
bun run sandbox:probe   # currencies, banks, settlement, quotes, endpoint access
bun run sandbox:money   # per-currency precision (NGN, USD, UGX, RWF, XOF, XAF, …)
bun run sandbox:xof     # the XOF/XAF exponent question specifically
```

## 2. Run the integration suite

32 assertions over the real API: bank lists and account resolve, catalog CRUD,
one-off and catalog checkouts, verify, payment list mapping, customers and portal
sessions, payout destinations, quotes, subscriptions, and webhook signature
handling.

```bash
bun run test:sandbox
```

Refund assertions need a paid charge (Bachs has no "mark as paid" API):

```bash
bun run sandbox:pay                  # drives the hosted checkout in Chromium
BACHS_E2E_CHARGE_ID=ch_... bun run test:sandbox
```

## 3. Run the full lifecycle

`initialize → verify → pay → fetch → refund → payout destination → quote →
payout → webhook → cleanup` in one command, printing every step.

```bash
bun run sandbox:e2e
```

`KEEP=1` leaves the created objects in place for inspection. Otherwise products
are archived and destinations/endpoints deleted.

## 4. Register a webhook endpoint

The adapter needs a `whsec_...`; Bachs only shows it when the endpoint is
created. In the dashboard:

| Field | Value |
|---|---|
| **Endpoint URL** | `https://<your-public-host>/webhooks/bachs` |
| **Name** | anything, e.g. `payment-sdk-sandbox` |
| **Event source** | **Account events** — one merchant account. Choose *Connected account events* only if you are a Connect platform receiving events for accounts you own, and *all* for both |
| **Events** | at least the ones you fulfil on: `collection.succeeded`, `collection.failed`, `collection.underpaid`, `checkout.completed`, `checkout.expired`, `refund.created`, `refund.paid`, `refund.failed`, `payout.created`, `payout.paid`, `payout.failed`, plus `customer.*`, `invoice.*`, `customer.subscription.*`, `dispute.*`, `conversion.*`, `payment_method.saved` if you use them. Anything not selected is **never delivered** |

Or create it from code, which returns the secret in the response:

```ts
const endpoint = await fetch("https://sandbox-api.bachs.io/v1/webhooks/endpoints", {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.BACHS_SECRET_KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "payment-sdk-sandbox",
    url: "https://<your-public-host>/webhooks/bachs",
    event_types: ["collection.succeeded", "collection.failed", "refund.paid", "payout.paid"],
    event_source: "account",
  }),
});
// endpoint.signing_secret → BACHS_WEBHOOK_SECRET
```

Then run the receiver, which verifies with the SDK and records every delivery:

```bash
BACHS_WEBHOOK_SECRET=whsec_... bun run scripts/webhook-receiver.ts
cloudflared tunnel --url http://localhost:8787
```

## What the last run proved (2026-10-19)

Sandbox account: NG platform, **USD balance**, adaptive pricing on.

| Finding | Evidence |
|---|---|
| **XOF and XAF are two-decimal at Bachs**, not zero-decimal as ISO 4217 says | Sending `"1234.56"` to XOF/XAF/USD is echoed back unchanged; `"1000"` returns `"1000.00"`. The SDK's zero-decimal set was wrong and sent those amounts at 1/100 — fixed in RC15 |
| **UGX/RWF are two-decimal too** | Same probe; matches the SDK |
| **A settlement currency can differ from the charge currency** | A USD 20.00 checkout was charged as NGN 28,984.85 with `settlement_currency: "USD"`, `settlement_amount: "20.00"` |
| **Partial refunds are sized in the settlement currency** | `amount: "5.00"` against that charge succeeded as USD 5.00. The SDK now refuses a refund in any other currency before sending |
| **Refunds need a populated `settlement_amount`** | Charges where it was `null` returned `INTERNAL_ERROR` from Bachs; the charge with `"20.00"` refunded fine. A provider-side precondition the SDK cannot detect locally |
| **`GET /v1/payments/charges/{id}` accepts only charge ids** | A `chk_` id returns `404 Charge not found`; `ch_` works. The adapter skips the lookup for a checkout id and falls back to the charge currency |
| **Creating a payout destination can auto-approve** | The sandbox returned `status: "approved", is_usable: true` immediately; production starts at `pending_review`. `TransferRecipient.status` reports whatever the provider says |
| **Webhook signatures are `HMAC-SHA256("{timestamp}.{body}")` in seconds** | Recomputed the real delivery's `x-bachs-signature` byte-for-byte. `x-bachs-signature-v2: t=…,v1=…` is also sent, plus legacy `x-syncpay-*` aliases |
| **Webhook payloads are not the REST payloads** | `data.status` is uppercase (`"SUCCEEDED"`), the charge is under `data.charge_id` (not `payment_id`), and `settlement_amount` can be the literal string `"None"`. The webhook layer passes the payload through verbatim, so read `charge_id` and do not money-parse `settlement_amount` |
| **Bachs validates customer email deliverability** | `@example.com` is rejected with `EMAIL_NOT_DELIVERABLE`; use a domain with MX records |
| **Payout quotes work as documented** | `createQuote` returned `pqt_…`, `from_amount: "10.00"`, `to_amount: "13492.66"` at 1349.27 NGN/USD, and `initiate({ quoteId })` created a real payout |

## Cleanup

Objects created by the probes and suite are prefixed `sdk-probe`, `sdk-e2e`, and
`sdk-it`. `sandbox:e2e` cleans up after itself unless `KEEP=1`; the probe scripts
leave products and destinations for inspection. Remove leftovers with the API:

```bash
curl -X DELETE "https://sandbox-api.bachs.io/v1/payouts/destinations/<pd_...>" \
  -H "Authorization: Bearer $BACHS_SECRET_KEY"
curl -X DELETE "https://sandbox-api.bachs.io/v1/webhooks/endpoints/<whe_...>" \
  -H "Authorization: Bearer $BACHS_SECRET_KEY"
```

## Rotating the endpoint secret

`POST /v1/webhooks/endpoints/{id}/rotate-secret` returns a new secret and keeps
both valid during the overlap, so deliveries carry several `v1=` values. The
adapter accepts any match — covered by the rotation test in
`src/infrastructure/providers/bachs/bachs-webhook.test.ts`.
