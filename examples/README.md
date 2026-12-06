# @theengineerscanvas/payment Examples

Example integrations for popular Node.js frameworks.

## Examples

| Framework | Directory | Key Features |
|-----------|-----------|--------------|
| Next.js (App Router) | `nextjs/` | Server Actions (`actions.ts`) + Route Handler (`route.ts`), raw body from `text()`/`arrayBuffer()`, Paystack and Bachs |
| Hono | `hono/` | Minimal API, raw body, health check |
| Express | `express/` | Middleware stack, `express.raw()`, event subscriptions, refunds |
| NestJS | `nestjs/` | Dynamic module (`forRoot`/`forRootAsync`), DI token, webhook controller, raw body via `NestFactory.create(rawBody: true)` |

## Bachs flow in the Next.js example

| File | Shows |
|------|-------|
| `app/api/webhooks/bachs/route.ts` | Verified webhook endpoint: raw body, `whsec_` secret, event routing, retry semantics |
| `app/checkout/bachs/actions.ts` | Server actions: one-off checkout, **subscription checkout via a catalog cart**, creating a recurring product |
| `app/checkout/bachs/overlay-checkout.tsx` | Client component: hosted checkout in a modal via `bachs.js` (completion events are UI only) |
| `app/billing/portal/route.ts` | Customer portal redirect — session-derived customer id, no-store caching |
| `app/billing/success/page.tsx` | `?checkout_id=` verification for the receipt page (fulfilment is still webhook-driven) |


## Next.js Pattern

The Next.js example splits concerns using modern App Router patterns:

### Server Action (`app/checkout/actions.ts`)
```tsx
// Server Component — called from a <form action={...}>
import { initializePayment } from "@/app/checkout/actions";

export function CheckoutForm() {
  return (
    <form action={initializePayment}>
      <input name="amount" type="number" />
      <input name="email" type="email" />
      <input name="reference" type="text" />
      <button type="submit">Pay with Paystack</button>
    </form>
  );
}
```

Initialization and verification use `"use server"` directives — the idiomatic Next.js 14+ way to call server-side code from the client.

### Route Handler (`app/api/webhooks/payment/route.ts`)
```ts
// app/api/webhooks/payment/route.ts
export async function POST(req: Request) { ... }
```

The webhook endpoint must be a Route Handler because Paystack POSTs to a raw URL endpoint. Server Actions have CSRF protection that blocks external callers.

## Running

Each example is self-contained. Copy the relevant files into your project.

All examples require:

```bash
bun add --exact @theengineerscanvas/payment@0.1.0-rc.16
# or
npm install --save-exact @theengineerscanvas/payment@0.1.0-rc.16
```

Set environment variables:

```bash
export PAYSTACK_SECRET_KEY=sk_test_your_key
export PAYSTACK_WEBHOOK_SECRET=your_webhook_secret

# Bachs (sandbox keys route to the sandbox host automatically)
export BACHS_SECRET_KEY=sk_sandbox_your_key
export BACHS_WEBHOOK_SECRET=whsec_your_endpoint_secret
```

> Bachs refuses `localhost` for `success_url`/`cancel_url` (sandbox included) — use a tunnel
> such as `cloudflared` or `ngrok` while developing locally.
