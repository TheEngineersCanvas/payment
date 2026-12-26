# Integration checklist — Bachs, NGN, Next.js (production)

Scope: one Next.js (App Router) app, one Bachs merchant account, Naira.
Paystack is deliberately out of scope for this pass.

Status of every item below is **closed** against the v0.1.0-rc.18 build,
except publication checks explicitly marked pending: each "Verified" column
names how it was proven, or says what still needs your account or the registry.
The public npm publish is the final release step; the install row records the
command that confirms the artifact after publication.

---

## 1. Pre-flight (once per environment)

```bash
BACHS_SECRET_KEY=sk_live_... BACHS_WEBHOOK_SECRET=whsec_... \
BACHS_CONFIRM_LIVE=1 bun run bachs:preflight
# Add `-- --require-opay` when OPay is a launch requirement; without it a
# disabled NGN_OPAY is reported as informational only.
```

The script refuses to touch a live key without `BACHS_CONFIRM_LIVE=1`, then checks:

| Check | What it means for NGN |
|---|---|
| Secret key prefix | `sk_live_`/`sk_sandbox_` routes to the matching host automatically |
| `NGN accepted` | NGN is in the account's supported fiat list |
| `NGN collection methods` | `NGN_CARD` and/or `NGN_BANK_TRANSFER` are enabled |
| `NGN OPay` | Reports `NGN_OPAY` from `enabled_payment_methods`; optional by default, blocking with `-- --require-opay` |
| **Settlement currency** | **The important one.** If the balance is NGN, charges settle in NGN and partial refunds are NGN. If the balance is USD (conversion), `charge.currency` is NGN but `settlement_currency` is USD, and a partial refund must be issued in USD. A production Naira account normally settles in NGN |
| Webhook secret + endpoint | A `whsec_` secret and at least one enabled HTTPS endpoint subscribed to the required events |
| Capabilities | `ngn_card_collection`, `bank_transfer` present |
| NGN bank list | Institutions returned for `country=NG` (254 on the validation account) |

Current sandbox result from the pre-OPay run: **9 pass, 2 warn, 1 fail** across 12
checks — the fail was the deleted test endpoint, and the warnings are the
USD-balance conversion that your NGN account will not have. RC18 adds the
`NGN OPay` row, so a rerun reports 13 checks (that row is informational when
disabled, or a pass when enabled). Re-running with your live key is the first
task on the project.

---

## 2. Package and environment

| Item | Status | Verified |
|---|---|---|
| Install from public npm, no registry token | ⏳ pending publish | After `next` publication, run `npm view @theengineerscanvas/payment@0.1.0-rc.18 version` and a clean-room exact install; no `.npmrc` |
| Pin the version exactly | ✅ | `0.1.0-rc.18`; pre-1.0, breaking changes are allowed between RCs |
| Node 18+ | ✅ | CI matrix runs 18/20/22; `engines` declares `>=18` |
| ESM and CJS both resolve | ✅ | `attw` 🟢 on node10/node16-CJS/node16-ESM/bundler, all three entry points |
| `node:crypto` available | ✅ | The SDK uses it for HMAC and the content-hash event id, so the route must run on the **Node runtime** |
| Zero runtime dependencies | ✅ | `package.json` has none |

```bash
bun add --exact @theengineerscanvas/payment@0.1.0-rc.18
# or
npm install --save-exact @theengineerscanvas/payment@0.1.0-rc.18
```

---

## 3. Next.js wiring

| Item | Status | Verified |
|---|---|---|
| Webhook route declares the Node runtime | ✅ (fixed) | `export const runtime = "nodejs"` in the example; the Edge runtime cannot import `node:crypto` |
| Webhook route is dynamic | ✅ (fixed) | `export const dynamic = "force-dynamic"` |
| Raw body read before parsing | ✅ | `await request.text()`; re-serialising breaks HMAC |
| Signature headers forwarded | ✅ | Live capture carried `x-bachs-signature-v2`, `x-bachs-signature`, `x-bachs-timestamp`; the adapter reads all of them |
| Secret only in server env | ✅ | `BACHS_SECRET_KEY`, `BACHS_WEBHOOK_SECRET` in `.env.local`; never `NEXT_PUBLIC_` |
| Client created per server process | ✅ | Module-scope `createPaymentClient`; stateless apart from the in-process event bus |
| No reliance on `client.events` for cross-request work | ✅ | Serverless instances do not share listeners — fulfil directly in the route |
| Return 2xx quickly | ✅ | Logging in the example; heavy work must be queued |

A minimal production route:

```ts
import { createPaymentClient } from "@theengineerscanvas/payment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const client = createPaymentClient({
  providers: {
    bachs: {
      secretKey: process.env.BACHS_SECRET_KEY!,
      webhookSecret: process.env.BACHS_WEBHOOK_SECRET!,
    },
  },
  defaultProvider: "bachs",
});

export async function POST(request: Request) {
  const rawBody = await request.text();
  const result = await client.webhooks.receive({
    rawBody,
    headers: Object.fromEntries(request.headers.entries()),
  });

  if (!result.ok) {
    // 401 tells you (and Bachs) the signature failed; it will be retried.
    return Response.json({ error: result.error.message }, { status: 401 });
  }

  const event = result.value;
  if (event.type === "payment.succeeded") {
    const payload = event.payload as { charge_id?: string; reference?: string };
    await fulfilOnce(event.id, payload.charge_id ?? payload.reference ?? "");
  }

  return Response.json({ received: true });
}
```

`fulfilOnce` must be durable (a unique constraint on the event id is the simplest
correct implementation). It must be idempotent and safe to call twice.

---

## 4. Money (NGN)

| Item | Status | Verified |
|---|---|---|
| Amounts are minor units (kobo) | ✅ | `Money({ amount: 7_500_000, currency: "NGN" })` = ₦75,000.00 |
| `Currency.NGN` constant / validator | ✅ | Contract + dist smoke tests |
| Two-decimal conversion to Bachs' decimal strings | ✅ | Live: `"100.00"` stored as `"100.00"`; XOF/XAF also two-decimal at Bachs |
| Charge vs settlement currency modelled separately | ✅ | Live: USD 20.00 checkout charged NGN 28,984.85 with `settlementAmount` USD 20.00 |
| Three-decimal currencies refused | ✅ | `ValidationError` before any request |
| OPay channel is NGN-only and fail-closed | ✅ | `["opay"]` sends only `NGN_OPAY`; non-NGN and catalog/no-currency requests return `ValidationError` before Bachs. OPay cannot be refunded through Bachs |

Record **both** figures if you report revenue in NGN: `payment.amount` is what
was charged; `payment.settlementAmount` is what lands in the balance (list rows
only — `fetch` has no settlement field).

---

## 5. Webhooks

| Item | Status | Verified |
|---|---|---|
| Signature verification | ✅ | Recomputed a real delivery byte-for-byte: `HMAC-SHA256("{unix_seconds}.{body}")` |
| Legacy header pair accepted | ✅ | `x-bachs-signature` + `x-bachs-timestamp` |
| Rotation (several `v1=`) accepted | ✅ | Test covers old+new in one header |
| Stale replay rejected | ✅ | 300 s tolerance, configurable via `options.webhookToleranceSeconds` |
| Tampered body rejected | ✅ | Integration test |
| Dedupe key available | ✅ | `event.id`; falls back to a content hash only for Paystack, which sends none |
| Typed webhook data | ✅ / documented | Verified refunds expose `event.refund`; disputes expose `event.dispute` and map `won/lost/closed/prevented` to terminal states. Unknown statuses stay non-terminal |
| Payload shape | ✅ | Real payloads: `payload.charge_id` (no `payment_id`), uppercase `payload.status`, `settlement_amount` can be `"None"`; refund webhooks omit currency/timestamps (use typed `event.refund`) |
| Dispute payloads | ⚠️ documented contract | Typed `Dispute` on `dispute.created/updated/won/lost` is pinned to Bachs' published examples; the sandbox account has no disputes and cannot trigger them |
| Order independence | ✅ | `checkout.completed` and `collection.succeeded` both arrive; key fulfilment on `charge_id` |
| Endpoint disable risk | ✅ | Bachs disables an endpoint after 72 h of consecutive failures — alert on non-2xx |

Required subscriptions: `collection.succeeded`, `collection.failed`,
`checkout.completed`, `refund.paid`, `refund.failed`. Recommended:
`collection.underpaid`, `checkout.expired`, `refund.created`, `payout.*`,
`customer.subscription.*`, `invoice.*`.

---

## 6. Refunds

| Item | Status | Verified |
|---|---|---|
| Amount carries its currency | ✅ | `refunds.create({ amount: Money(...) })` |
| Sized in the settlement currency | ✅ | Live partial refund of USD 5.00 against a USD-converted charge |
| Wrong currency refused locally | ✅ | `ValidationError` naming both currencies, no request sent |
| One refund per charge | ✅ | Documented provider rule; adapter checks `is_refundable` first |
| Refund status polling | ✅ | `refunds.fetch(id)`; `needs-attention` surfaces as `providerStatus` |
| NGN-native refund | ⚠️ **your account must confirm** | Not executable on the validation account: its USD balance left `settlement_amount` null and Bachs returned `INTERNAL_ERROR`. On an NGN-settling account the same call should size in NGN — test one ₦100 refund before launch |

---

## 7. Payouts (only if you pay out)

| Item | Status | Verified |
|---|---|---|
| Bank list + account resolve (NGN) | ✅ | 254 banks; resolve round-trips |
| Destination creation | ✅ | Live; `status` reports `pending_review` or `approved` |
| Same-currency payout | ✅ | Live payout created from the sandbox balance |
| Cross-currency quote | ✅ | `createQuote` → `pqt_…`; `initiate({ quoteId })` created the payout |
| `amount` XOR `quoteId` | ✅ | `ValidationError` before any request |
| Reference limit | ✅ | Bachs accepts up to 128 characters (no Paystack-style 16-char minimum) |
| OTP-held transfers | ⚠️ | Paystack-only observation; not applicable to Bachs |

---

## 8. Known gaps (do not design around them)

- **No per-call provider routing.** One client = one default provider.
- **No invoices, disputes, or settlements read model.** Webhook types are
  normalised, but there is no `client.invoices`.
- **Subscription lifecycle is not live-validated end to end.** Products (one-off
  and recurring) and listing are live; a checkout → subscription → renewal →
  cancel cycle was not run.
- **Crypto rails unrepresentable.** `Currency` is ISO 4217 by design.
- **Pre-1.0.** Expect at least one breaking change before 1.0.

---

## 9. Go-live sequence

1. `bun run bachs:preflight` with the live key → resolve every `fail`, read every `warn`. Add `-- --require-opay` if launching OPay.
2. Deploy the webhook route; register the endpoint with the required events; store the `whsec_`.
3. Send a real ₦100 card payment through the hosted checkout.
4. Confirm the webhook arrived, verified, and fulfilled **once** (replay it and check the dedupe).
5. Refund ₦100 (full). Confirm `refunds.fetch` shows `succeeded`.
6. Partial refund ₦50 on a second payment. Confirm the currency rule matches your balance.
7. If offering OPay, initialize with `channels: ["opay"]`, confirm the checkout offers OPay only, and complete a small real payment. Do not attempt a Bachs refund for it.
8. Only then enable payouts, if used.
9. Keep Paystack out of the routing until its test-mode pass.

## 10. Monitoring

- Alert on webhook non-2xx (72 h of failures disables the endpoint).
- Alert on `providerStatus: "needs-attention"` refunds — they need a human.
- Reconcile daily: `payments.list` against your orders, both `amount` and
  `settlementAmount`.
- Track `health()` per provider on a schedule.
