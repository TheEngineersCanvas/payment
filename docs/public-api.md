# Public API

Complete public API reference for `@theengineerscanvas/payment`.

## createPaymentClient(config)

Factory function. Returns a `PaymentClient`.

```ts
import { createPaymentClient } from "@theengineerscanvas/payment";

const client = createPaymentClient({
  providers: {
    paystack: { secretKey: process.env.PAYSTACK_SECRET_KEY! },
  },
  defaultProvider: "paystack",
});
```

### PaymentClientConfig

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `providers` | `Record<Provider, ProviderConfig>` | Yes | Provider configurations keyed by provider name |
| `defaultProvider` | `Provider` | No | Default provider for operations. First configured provider if omitted |
| `logging` | `{ level: "debug" \| "info" \| "warn" \| "error" }` | No | Enables console logging at the given level |
| `http` | `HttpClientConfig` | No | Client-wide defaults: `timeoutMs` and `baseUrl` (a provider's own value wins) |
| `retry` | `RetryConfig` | No | `maxRetries` (default 1, idempotent requests only) and `delayMs` (base retry delay, default 500 ms plus jitter). Invalid values throw `ConfigurationError` |
| `eventBus` | `EventBus` | No | Custom event bus implementation |
| `clock` | `Clock` | No | Custom clock (for testing) |
| `idGenerator` | `IdGenerator` | No | Custom ID generator (for testing) |
| `logger` | `Logger` | No | Custom logger implementation |
| `httpClient` | `HttpClient` | No | Custom HTTP client implementation |

### ProviderConfig

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `secretKey` | `string` | Yes | Provider secret/API key |
| `publicKey` | `string` | No | Provider public key (if needed) |
| `webhookSecret` | `string` | No | Webhook signing secret. Defaults to `secretKey` |
| `baseUrl` | `string` | No | Override base URL (e.g., sandbox). Must be `https://` unless the next field opts in |
| `allowInsecureBaseUrl` | `boolean` | No | Allow an `http://` base URL for local stubs and test harnesses. Off by default: an insecure URL throws `ConfigurationError` at construction |
| `timeoutMs` | `number` | No | Request timeout in ms (default: 30000, or `http.timeoutMs`) |
| `enabled` | `boolean` | No | Enable/disable provider (default: true) |

### fromEnv()

Environment variable convenience:

```ts
const client = createPaymentClient.fromEnv();

// Checks in order:
// 1. TEC_PAYMENT_* namespace (explicit)
// 2. Provider-native variables (e.g., PAYSTACK_SECRET_KEY)

// Reads from:
// TEC_PAYMENT_DEFAULT_PROVIDER=paystack  (or PAYSTACK_* for provider config)
// TEC_PAYMENT_PAYSTACK_SECRET_KEY=sk_... (or PAYSTACK_SECRET_KEY)
// TEC_PAYMENT_PAYSTACK_WEBHOOK_SECRET=... (or PAYSTACK_WEBHOOK_SECRET)
// TEC_PAYMENT_PAYSTACK_BASE_URL=...      (or PAYSTACK_BASE_URL)
// TEC_PAYMENT_BACHS_SECRET_KEY=sk_sandbox_... (or BACHS_SECRET_KEY)
// TEC_PAYMENT_BACHS_WEBHOOK_SECRET=whsec_...  (or BACHS_WEBHOOK_SECRET)
// TEC_PAYMENT_BACHS_BASE_URL=...              (or BACHS_BASE_URL)
// TEC_PAYMENT_BACHS_TIMEOUT_MS=30000
// TEC_PAYMENT_LOGGING_LEVEL=debug|info|warn|error
```

## PaymentClient

| Property | Type | Description |
|----------|------|-------------|
| `payments` | `PaymentService` | Initialize, verify, fetch, list payments |
| `refunds` | `RefundService` | Create and fetch refunds |
| `transfers` | `TransferService` | List bank codes, resolve accounts, create recipients, quote cross-currency payouts, initiate/fetch/list transfers |
| `products` | `ProductService` | Catalog: create, read, update, archive products |
| `subscriptions` | `SubscriptionService` | List, inspect, change, and cancel subscriptions |
| `customers` | `CustomerService` | Billing customers and hosted portal sessions |
| `webhooks` | `WebhookService` | Receive and verify webhooks |
| `events` | `EventSubscription` | Subscribe to domain events |
| `providers` | `ProviderRegistry` | Introspect configured providers |
| `health()` | `Promise<HealthStatus[]>` | Health check all providers |

`products`, `subscriptions`, and `customers` require a provider that implements the
subscription capability (Bachs). On any other provider each call resolves to an
`UnsupportedProviderError` (`code: "UNSUPPORTED"`, `category: "unsupported"`) rather than
throwing, so capability checks are not required. Use `isSubscriptionProvider()` when
building your own provider-aware logic.

## ProductService

```ts
interface ProductService {
  list(query?: ProductListQuery): Promise<Result<Page<Product>, PaymentError>>;
  fetch(id: string): Promise<Result<Product, PaymentError>>;
  create(input: CreateProductInput): Promise<Result<Product, PaymentError>>;
  update(id: string, input: UpdateProductInput): Promise<Result<Product, PaymentError>>;
  archive(id: string): Promise<Result<Product, PaymentError>>;
  unarchive(id: string): Promise<Result<Product, PaymentError>>;
}
```

`CreateProductInput.billingCycle` makes a product recurring and is **immutable** afterwards
(Bachs rejects a changed cadence) — create a new product to change how often it bills.
`UpdateProductInput` therefore has no `billingCycle`. Products page by cursor: pass
`Page.nextCursor` as `query.cursor`. Archived products stop selling but keep billing
existing subscriptions.

## SubscriptionService

```ts
interface SubscriptionService {
  list(query?: SubscriptionListQuery): Promise<Result<Page<Subscription>, PaymentError>>;
  fetch(id: string): Promise<Result<Subscription, PaymentError>>;
  update(id: string, input: UpdateSubscriptionInput): Promise<Result<Subscription, PaymentError>>;
  cancel(id: string, input?: CancelSubscriptionInput): Promise<Result<Subscription, PaymentError>>;
}
```

There is no create call: a subscription begins when a customer completes a checkout for a
recurring product, and completion arrives as `subscription.created`. `update()` accepts
**exactly one** intent per call (`productId`, `trialEnd`, `paymentMethodId`, or `metadata`);
combining them throws `ValidationError` because the provider rejects combined intents.
`prorationBehavior` (`invoice_now` — the default — `next_cycle`, or `none`) accompanies a plan
change. `cancel({ atPeriodEnd: true })` keeps access until the period ends; the default is
immediate. Successful `update`/`cancel` calls emit `subscription.updated` /
`subscription.canceled` on the event bus.

## CustomerService

```ts
interface CustomerService {
  list(query?: CustomerListQuery): Promise<Result<Page<Customer>, PaymentError>>;
  fetch(id: string): Promise<Result<Customer, PaymentError>>;
  create(input: CreateCustomerInput): Promise<Result<Customer, PaymentError>>;
  update(id: string, input: UpdateCustomerInput): Promise<Result<Customer, PaymentError>>;
  createPortalSession(customerId: string): Promise<Result<PortalSession, PaymentError>>;
}
```

`createPortalSession()` returns a short-lived, pre-authenticated URL for the provider's hosted
customer portal (subscriptions, invoices, cards, profile). The URL is a **credential**: mint one
per request, never log it, never cache it.

## PaymentService

```ts
interface PaymentService {
  initialize(req: PaymentRequest): Promise<Result<Payment, PaymentError>>;
  verify(ref: PaymentReference): Promise<Result<Payment, PaymentError>>;
  fetch(id: string): Promise<Result<Payment, PaymentError>>;
  list(query: ListQuery): Promise<Result<Page<Payment>, PaymentError>>;
}
```

### initialize(req)

```ts
const result = await client.payments.initialize({
  amount: Money({ amount: 500000, currency: "NGN" }),
  reference: PaymentReference("order-9001"),
  customer: { kind: "new", email: "customer@example.com" },
  callbackUrl: "https://myapp.com/verify",
});
```

Returns `Payment` with `authorizationUrl` for redirect-based flows.

### verify(reference)

```ts
const result = await client.payments.verify(PaymentReference("order-9001"));
```

Queries the provider API directly. Never trusts redirect query params.

- **Paystack** looks the reference up; `result.value.reference` is the reference
  you supplied.
- **Bachs cannot look up by your reference.** Pass the provider id: a checkout id
  (`chk_`) reads the checkout session, a payment id (`ch_`/`chrg_`/`pay_`) reads
  the payment. Any other value returns `ProviderBadRequestError` with guidance.
  Once payment has been attempted, Bachs embeds the charge in the session, and
  `result.value.id` is therefore the **charge id** (what refunds and webhooks
  use), not the checkout id you passed. Keep both.

### fetch(id)

```ts
const result = await client.payments.fetch("3811142484");
```

Looks up a payment by its provider-assigned ID.

### list(query)

```ts
const result = await client.payments.list({
  page: 1,
  perPage: 50,
  from: new Date("2026-01-01"),
  to: new Date("2026-01-31"),
});
```

Returns `Page<Payment>` with `{ items, total, page, perPage }`.

## RefundService

```ts
interface RefundService {
  create(input: RefundCreateInput): Promise<Result<Refund, PaymentError>>;
  fetch(id: string): Promise<Result<Refund, PaymentError>>;
}
```

### create(input)

```ts
// Full refund
const result = await client.refunds.create({
  paymentId: "3811142484",
  reason: "Customer requested refund",
});

// Partial refund
const result = await client.refunds.create({
  paymentId: "3811142484",
  amount: Money({ amount: 100000, currency: "NGN" }),
  reason: "Partial refund",
});
```

### fetch(id)

```ts
const result = await client.refunds.fetch("ref-500");
```

Returns the current `Refund` status. Requires provider support.

## TransferService

```ts
interface TransferService {
  listBankCodes(currency: Currency, options?: { country?: string }): Promise<Result<ReadonlyArray<BankCode>, PaymentError>>;
  resolveAccount(input: { accountNumber: string; bankCode: string; currency: Currency; country?: string }): Promise<Result<ResolveAccountResult, PaymentError>>;
  createRecipient(input: CreateRecipientInput): Promise<Result<TransferRecipient, PaymentError>>;
  createQuote(input: TransferQuoteInput): Promise<Result<TransferQuote, PaymentError>>;
  initiate(input: InitiateTransferInput): Promise<Result<Transfer, PaymentError>>;
  fetch(id: string): Promise<Result<Transfer, PaymentError>>;
  list(query: ListQuery): Promise<Result<Page<Transfer>, PaymentError>>;
}
```

### listBankCodes(currency, options?)

```ts
const result = await client.transfers.listBankCodes(Currency("NGN"));
// returns BankCode[]: [{ code: "044", name: "Access Bank", currency: "NGN" }, ...]

// Bachs resolves banks by country and falls back to the platform's own country,
// so a currency it does not map needs an explicit one:
const gb = await client.transfers.listBankCodes(Currency("GBP"), { country: "GB" });
```

Requires `ProviderCapabilities.supportsTransfers` to be true and the currency to be in `supportedTransferCurrencies`. Paystack pages the full bank list (cursor) and drops deactivated institutions; Bachs fails locally with `ValidationError` when neither the currency nor `country` identifies one, rather than mislabelling another country's banks.

### resolveAccount(input)

```ts
const result = await client.transfers.resolveAccount({
  accountNumber: "0123456789",
  bankCode: "044",
  currency: Currency("NGN"),
});
// returns { accountName: "JOHN DOE" }
```

### createRecipient(input)

```ts
const result = await client.transfers.createRecipient({
  name: "John Doe",
  accountNumber: "0123456789",
  bankCode: "044",
  currency: Currency("NGN"),
});
// returns TransferRecipient with recipient.code
```

### initiate(input)

```ts
const result = await client.transfers.initiate({
  amount: Money({ amount: 1000000, currency: "NGN" }),
  recipientCode: "RCP_abc123",
  reference: "payout_2026_10_17_0012", // Paystack: 16-50 chars of [a-z0-9-_]
  reason: "Monthly payout",
  currency: Currency("NGN"),
});
// returns Transfer with status

// Cross-currency payout (Bachs): quote first, then send quoteId and no amount.
const quote = await client.transfers.createQuote({
  fromCurrency: Currency("USD"),
  toCurrency: Currency("NGN"),
  amount: Money({ amount: 10000, currency: "USD" }),
});
if (quote.ok) {
  await client.transfers.initiate({
    quoteId: quote.value.id,
    recipientCode: "pd_7Kq2mNv4XbR9dLc0",
    reference: "payout_2026_10_17_0013",
    currency: Currency("NGN"),
  });
}
```

Emits `transfer.initiated` (pending/processing) or `transfer.failed` events. Accepts `correlationId` and `idempotencyKey`. The returned `Transfer` carries the recipient when the provider payload or a destination lookup can resolve it, plus `fee`/`totalDebited`/`sourceCurrency` when the provider reports them.

### fetch(id)

```ts
const result = await client.transfers.fetch("500");
// returns Transfer
```

### list(query)

```ts
const result = await client.transfers.list({ page: 1, perPage: 50 });
// returns Page<Transfer>
```

## WebhookService

```ts
interface WebhookService {
  receive(input: WebhookInput): Promise<Result<WebhookEvent, WebhookValidationError>>;
}
```

### receive(input)

```ts
const result = await client.webhooks.receive({
  rawBody: req.body,         // Uint8Array | string — must be exact bytes (Buffer works)
  signature: req.headers["x-paystack-signature"],
  provider: "paystack",       // optional — auto-detected if omitted
});
```

The `rawBody` must be the exact bytes the provider POSTed. See `docs/security.md` for the raw body contract.
Verified Bachs refund and dispute events include typed `refund` / `dispute` projections alongside
the unchanged `payload` and `raw` objects; mapping is local and never makes a provider request.

## EventSubscription

```ts
type Unsubscribe = () => void;

interface EventSubscription {
  on<T extends PaymentEventType>(type: T, handler: EventHandler<T>): Unsubscribe;
  onAny(handler: EventHandler): Unsubscribe;
}
```

### Events

| Event | Payload |
|-------|---------|
| `payment.initialized` | `{ type, payment, occurredAt, correlationId }` |
| `payment.pending` | `{ type, payment, occurredAt, correlationId }` |
| `payment.succeeded` | `{ type, payment, occurredAt, correlationId }` |
| `payment.failed` | `{ type, payment, occurredAt, correlationId }` |
| `verification.completed` | `{ type, payment, occurredAt, correlationId }` |
| `webhook.received` | `{ type, provider, eventId, eventType, originalType, payload, occurredAt, correlationId }` |
| `refund.initiated` | `{ type, refund, occurredAt, correlationId }` |
| `refund.succeeded` | `{ type, refund, occurredAt, correlationId }` |
| `refund.failed` | `{ type, refund, reason, occurredAt, correlationId }` |
| `transfer.initiated` | `{ type, transfer, occurredAt, correlationId }` |
| `transfer.succeeded` | `{ type, transfer, occurredAt, correlationId }` |
| `transfer.failed` | `{ type, transfer, reason, occurredAt, correlationId }` |
| `transfer.reversed` | `{ type, transfer, occurredAt, correlationId }` |

```ts
client.events.on("payment.succeeded", (event) => {
  console.log(`Payment ${event.payment.reference} succeeded`);
});

client.events.on("payment.failed", (event) => {
  console.log(`Payment ${event.payment.reference} failed`);
});
```

## Types

### Payment

```ts
interface Payment {
  readonly id?: string;
  readonly providerId: Provider;
  readonly reference: PaymentReference;
  /** Absent while a catalog checkout is still open: the provider prices the cart. */
  readonly amount?: Money;
  readonly fees?: Money;
  readonly netAmount?: Money;
  /** The settlement side of the payment, where the provider publishes it (Bachs). */
  readonly settlementAmount?: Money;
  readonly status: PaymentStatus;
  readonly customer: Customer;
  readonly authorizationUrl?: string;
  readonly accessCode?: string;
  readonly channel?: PaymentChannel;
  readonly attempts: ReadonlyArray<PaymentAttempt>;
  readonly metadata: Metadata;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly paidAt?: Date;
  readonly failureReason?: string;
}
```

`id` is the provider-assigned numeric ID. It is `undefined` after `initialize()` and only populated by `verify()` / `fetch()`. Use `reference` as the stable lifecycle lookup key.

- `fees` and `netAmount` are the provider-charged fee and net settlement amount (`amount - fees`). Available from `verify()` / `fetch()` / `list()` for successful transactions; `undefined` after `initialize()` and for non-successful statuses.
- `amount` is `undefined` on the `Payment` returned by `initialize()` for a catalog checkout (`products`), because the total is provider-priced. Read it from `verify()`/`fetch()`/`list()` or the webhook payload. Partial refunds are sized in `settlementAmount.currency` when the provider converts the charge (Bachs adaptive pricing).
- `accessCode` is the provider-issued access code (e.g., Paystack `access_code`). Available after `initialize()`; `undefined` for verified/fetched transactions.

### PaymentStatus

```ts
type PaymentStatus =
  | { kind: "initialized" }
  | { kind: "pending" }
  | { kind: "success"; paidAt: Date }
  | { kind: "failed"; reason: string; failedAt: Date }
  | { kind: "abandoned" }
  | { kind: "refunded"; refundedAt: Date; refundId: string };
```

### PaymentRequest

```ts
type PaymentRequest =
  | {
      readonly amount: Money;
      readonly products?: undefined;
      readonly customer: CustomerReference;
      readonly reference: PaymentReference;
      readonly callbackUrl?: string;
      readonly channels?: ReadonlyArray<PaymentChannel>;
      readonly metadata?: Metadata;
      readonly expiresAt?: Date;
      readonly idempotencyKey?: string;
      readonly correlationId?: string;
    }
  | {
      /** Catalog cart. Required to start a subscription on Bachs. */
      readonly products: ReadonlyArray<PaymentRequestItem>;
      readonly amount?: undefined;
      readonly customer: CustomerReference;
      readonly reference: PaymentReference;
      readonly callbackUrl?: string;
      readonly channels?: ReadonlyArray<PaymentChannel>;
      readonly metadata?: Metadata;
      readonly expiresAt?: Date;
      readonly idempotencyKey?: string;
      readonly correlationId?: string;
    };

interface PaymentRequestItem {
  readonly productId: string;
  readonly quantity?: number;
  readonly amount?: Money; // buyer-chosen amount for a custom (pay-what-you-want) price
}

type CustomerReference =
  | { kind: "new"; email: string; phone?: string; name?: string }
  | { kind: "existing"; providerCustomerId: string };
```

Supplying `products` creates the checkout from your catalog instead of a raw amount. Bachs
requires this to start a **subscription** (a recurring checkout needs a recurring catalog
product); a cart and a raw amount are mutually exclusive at the provider, so `amount` is
ignored when `products` is present. Paystack rejects catalog checkouts with
`UnsupportedProviderError`.

### Refund

```ts
interface Refund {
  readonly id: string;
  readonly paymentId: string;
  readonly providerId: Provider;
  readonly amount: Money;
  readonly reason: string;
  readonly status: RefundStatus;
  /** The provider's own status when `RefundStatus` cannot express it. */
  readonly providerStatus?: string;
  readonly initiatedAt: Date;
  readonly completedAt?: Date;
  readonly failureReason?: string;
  readonly metadata: Metadata;
}
```

### RefundStatus

```ts
type RefundStatus =
  | { kind: "pending" }
  | { kind: "processing" }
  | { kind: "succeeded"; settledAt: Date }
  | { kind: "failed"; reason: string; failedAt: Date };
```

### RefundWebhook

The verified refund view on `WebhookEvent.refund`. It is narrower than `Refund` because
provider webhook payloads can omit the refund currency and lifetime timestamps. `amount` is
present only when the payload itself carries both an amount and its currency.

```ts
interface RefundWebhook {
  readonly id: string;
  readonly paymentId: string;
  readonly providerId: Provider;
  readonly status: RefundStatus;
  /** The provider's raw status when `RefundStatus` cannot express it. */
  readonly providerStatus?: string;
  readonly reason: string;
  readonly reference?: string;
  readonly amount?: Money;
  readonly completedAt?: Date;
}
```

### Dispute

The verified dispute view on `WebhookEvent.dispute` for `dispute.created`, `dispute.updated`,
`dispute.won` and `dispute.lost`.

```ts
interface Dispute {
  readonly id: string;
  readonly paymentId?: string;
  readonly providerId: Provider;
  readonly amount: Money;
  readonly status: DisputeStatus;
  /** The provider's reason code for the dispute, when supplied. */
  readonly reason?: string;
  /** True while the bank is inquiring rather than filing a chargeback. */
  readonly inquiry: boolean;
  /**
   * Deadline snapshot from this event only. It can move earlier without a
   * provider webhook; read the dispute again before relying on it.
   */
  readonly responseDeadlineAt?: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}
```

### DisputeStatus

```ts
type DisputeStatus =
  | { kind: "needs_response" }
  | { kind: "under_review" }
  | { kind: "won"; resolvedAt: Date }
  | { kind: "lost"; resolvedAt: Date }
  | { kind: "closed"; resolvedAt: Date }
  | { kind: "prevented"; resolvedAt: Date }
  /** A status the SDK does not recognise; never treated as terminal. */
  | { kind: "unknown"; providerStatus: string };
```

`isFinalDisputeStatus(status)` returns true for `won`, `lost`, `closed` and `prevented`, and
false for every other status.

### WebhookEvent

```ts
interface WebhookEvent {
  readonly id: string;
  readonly provider: Provider;
  readonly type: string;
  readonly originalType: string;
  readonly createdAt: Date;
  readonly receivedAt: Date;
  /** The provider's verbatim `data` object, unchanged. */
  readonly payload: Readonly<Record<string, unknown>>;
  /** The verified refund view, when the payload contains enough to map safely. */
  readonly refund?: RefundWebhook;
  /** The verified dispute view, when the payload contains enough to map safely. */
  readonly dispute?: Dispute;
  readonly raw: Readonly<Record<string, unknown>>;
}
```

### Result<T, E>

```ts
type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

// Constructors
function ok<T>(value: T): Result<T, never>;
function err<E>(error: E): Result<never, E>;
function attempt<T, E>(fn: () => T): Result<T, E>;
```

```ts
const result = await client.payments.initialize(req);

if (result.ok) {
  const payment = result.value;  // typed as Payment
} else {
  const error = result.error;    // typed as PaymentError
}
```

### Money

```ts
// Branded number; the brand symbol is internal (do not construct manually).
type MinorUnits = number & { readonly [MinorUnitsSymbol]: true };

interface Money {
  readonly amount: MinorUnits;
  readonly currency: Currency;
}

// Factory (validates finite, non-negative integer)
function Money(input: { amount: number; currency: string }): Money;
```

### PaymentReference

```ts
// Branded string; the brand symbol is internal (do not construct manually).
type PaymentReference = string & { readonly [PaymentReferenceSymbol]: true };

// Factory (validates 6–100 chars of [A-Za-z0-9._=,+/-])
function PaymentReference(value: string): PaymentReference;
```

### Provider

```ts
// "paystack" today; any future provider id also type-checks via (string & {}).
type Provider = "paystack" | (string & {});

// Factory
function Provider(value: string): Provider;
```

### Currency

`Currency` is a branded union of ISO 4217 codes AND a runtime validator — it is
not an enum, but it offers enum-style constants for compile-time-known codes:

```ts
type Currency =
  | "NGN"
  | "GHS"
  | "ZAR"
  | "KES"
  | "USD"
  | "EUR"
  | "GBP"
  | (string & {}); // any valid 3-letter code still type-checks

// Validator factory (throws ValidationError for non-ISO 4217 input):
function Currency(value: string): Currency;

// Enum-style constants merged onto the validator:
namespace Currency {
  export const NGN: Currency;
  export const USD: Currency;
}

// Both idioms work:
Currency.NGN;    // => "NGN"
Currency("NGN"); // => "NGN"
```

### Metadata

```ts
type Metadata = Readonly<Record<string, string | number | boolean | null>>;
```

### Customer

```ts
interface Customer {
  readonly id: string;
  readonly email: string;
  readonly phone?: string;
  readonly name?: string;
  readonly metadata?: Metadata;
}
```

### RecurringCadence

```ts
interface RecurringCadence {
  readonly interval: "day" | "week" | "month" | "year";
  readonly frequency: number; // positive integer; 1 = every interval
}

// Validator factory (throws ValidationError for an unknown interval or bad frequency):
function RecurringCadence(input: { interval: string; frequency: number }): RecurringCadence;
```

### Product

```ts
type ProductStatus = "active" | "archived";
type PriceType = "fixed" | "free" | "custom";

interface Product {
  readonly id: string;
  readonly providerId: Provider;
  readonly name: string;
  readonly description?: string;
  readonly price: ProductPrice;
  readonly status: ProductStatus;
  readonly billingCycle?: RecurringCadence; // present on recurring products
  readonly trialPeriod?: RecurringCadence;  // free period before the first charge
  readonly metadata: Metadata;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly archivedAt?: Date;
}

interface ProductPrice {
  readonly priceType: PriceType;
  readonly currency: Currency;
  readonly amount?: Money;          // fixed
  readonly presetAmount?: Money;    // custom (pay what you want)
  readonly minimumAmount?: Money;
  readonly maximumAmount?: Money;
  readonly currencyOptions: ReadonlyArray<CurrencyPriceOption>;
}

// isRecurring(product) => boolean — convenience check for billingCycle presence
```

### Subscription

```ts
type SubscriptionStatus =
  | { readonly kind: "trialing"; readonly trialEnd: Date }
  | { readonly kind: "active" }
  | { readonly kind: "pastDue" }
  | { readonly kind: "unpaid" }
  | { readonly kind: "canceled"; readonly canceledAt: Date }
  | { readonly kind: "paused" };

interface Subscription {
  readonly id: string;
  readonly providerId: Provider;
  readonly customer: Customer;
  readonly productId?: string;
  readonly productName?: string;
  readonly status: SubscriptionStatus;
  readonly amount: Money;
  readonly billingCycle: RecurringCadence;
  readonly quantity: number;
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  readonly nextBilledAt?: Date;
  readonly cancelAtPeriodEnd: boolean;
  readonly canceledAt?: Date;
  readonly createdAt: Date;
  readonly metadata: Metadata;
}

// isSubscriptionActive(status)     — active or trialing (grants access)
// isSubscriptionDelinquent(status) — pastDue or unpaid (needs attention)
// isFinalSubscriptionStatus(status) — canceled
```

An unrecognised provider status maps to `paused`, never to `active`: new statuses must not
silently grant access.

### PortalSession

```ts
interface PortalSession {
  readonly id?: string; // psn_... — correlation only, not a credential
  readonly url: string; // short-lived credential; never log or cache
}
```

### PaymentChannel

```ts
type PaymentChannel =
  | "card"
  | "bank"
  | "ussd"
  | "qr"
  | "mobile_money"
  | "bank_transfer"
  | "opay"
  | (string & {});
```

`"opay"` is Bachs Pay with OPay, available on NGN checkouts only and not refundable through
Bachs. An explicit `"opay"` request without an NGN amount currency — including a catalog
checkout — returns `ValidationError` before calling Bachs; it never falls back to all
corridors. Bachs payment methods `OPAY`, `NGN_OPAY`, any `*_OPAY`, and list-item
`{ type: "ngn_opay" }` shapes project to `channel: "opay"`.

### PaymentAttempt

```ts
interface PaymentAttempt {
  readonly id: string;
  readonly status: PaymentStatus;
  readonly channel: PaymentChannel;
  readonly ipAddress?: string;
  readonly fees?: Money;
  readonly authorizationCode?: string;
  readonly bin?: string;
  readonly last4?: string;
  readonly bank?: string;
  readonly attemptedAt: Date;
}
```

### HealthStatus

```ts
interface HealthStatus {
  readonly healthy: boolean;
  readonly latencyMs: number;
  readonly timestamp: Date;
}
```

### Page\<T\>

```ts
interface Page<T> {
  readonly items: ReadonlyArray<T>;
  readonly total: number;
  readonly page: number;
  readonly perPage: number;
}
```

### ListQuery

```ts
interface ListQuery {
  readonly page?: number;
  readonly perPage?: number;
  readonly from?: Date;
  readonly to?: Date;
  readonly status?: string;
  readonly customer?: string;
}
```

### ProviderCapabilities

```ts
interface ProviderCapabilities {
  readonly supportsAuthorizationUrl: boolean;
  readonly supportsRecurring: boolean;
  readonly supportsPartialRefund: boolean;
  readonly supportsWebhooks: boolean;
  readonly supportsTransfers: boolean;
  /** `true` when the provider documents an `Idempotency-Key` on writes (Bachs). */
  readonly supportsIdempotencyKey?: boolean;
  readonly maxAmount?: Money;
  readonly supportedCurrencies: ReadonlyArray<Currency>;
  readonly supportedChannels: ReadonlyArray<PaymentChannel>;
  readonly supportedTransferCurrencies: ReadonlyArray<Currency>;
}
```

### RefundRequest

```ts
interface RefundRequest {
  readonly paymentId: string;
  readonly amount?: number;
  readonly reason: string;
  readonly reference: string;
  readonly idempotencyKey?: string;
  readonly correlationId?: string;
}
```

### RefundResult

```ts
interface RefundResult {
  readonly id: string;
  readonly paymentId: string;
  readonly amount: Money;
  readonly status: "pending" | "processing" | "succeeded" | "failed";
  /** The provider's own status when the four-state union cannot express it. */
  readonly providerStatus?: string;
  readonly reason: string;
  readonly reference: string;
  readonly createdAt: Date;
  readonly completedAt?: Date;
}
```

### WebhookInput

```ts
interface WebhookInput {
  readonly provider?: string;
  readonly rawBody: string | Uint8Array;
  /**
   * Optional single-value signature. Providers read their own headers; this is
   * a fallback for callers that already extracted the value (Paystack). Bachs
   * needs the header pair and ignores it.
   */
  readonly signature?: string;
  readonly headers?: Readonly<Record<string, string | readonly string[] | undefined>>;
}
```

### RefundCreateInput

```ts
interface RefundCreateInput {
  readonly paymentId: string;
  readonly amount?: Money;
  readonly reason: string;
  readonly reference?: string;
  readonly idempotencyKey?: string;
  readonly metadata?: Metadata;
  readonly correlationId?: string;
}
```

### Transfer

```ts
interface Transfer {
  readonly id: string;
  readonly providerId: Provider;
  /** Amount delivered to the destination. */
  readonly amount: Money;
  readonly recipient: TransferRecipient;
  readonly status: TransferStatus;
  readonly reference: string;
  readonly reason?: string;
  readonly transferCode?: string; // provider transfer code (e.g. Paystack TRF_...)
  readonly fee?: Money;
  /** Gross amount debited from the balance, when the provider reports it. */
  readonly totalDebited?: Money;
  /** Currency the balance was debited in (differs from `amount.currency` cross-currency). */
  readonly sourceCurrency?: Currency;
  readonly createdAt: Date;
  readonly completedAt?: Date;
  readonly failureReason?: string;
  readonly metadata: Metadata;
}
```

`fee` and `totalDebited` are in `sourceCurrency`; `amount` is in the destination
currency. They only add up (`totalDebited === amount + fee`) for a same-currency
payout.

### TransferStatus

```ts
type TransferStatus =
  | { readonly kind: "pending"; readonly requiresAction?: boolean }
  | { readonly kind: "processing" }
  | { readonly kind: "succeeded"; readonly settledAt: Date }
  | { readonly kind: "failed"; readonly reason: string; readonly failedAt: Date }
  | { readonly kind: "reversed"; readonly reversedAt: Date };
```

`isFinalTransferStatus(status)` returns `true` for `succeeded`, `failed`, and `reversed`.

`pending.requiresAction` is set when the provider is waiting on the merchant
before the payout can proceed (Paystack's `otp` state). There is no
finalize-transfer call in the SDK, so handle it in the Paystack dashboard or via
that provider's own tooling.

### TransferRecipient

```ts
interface TransferRecipient {
  readonly code: string;
  readonly name: string;
  readonly accountNumber: string;
  readonly bankCode: string;
  readonly currency: Currency;
  /** Provider review state where one exists (Bachs gates new destinations on approval). */
  readonly status?: "pending_review" | "approved" | "rejected";
  readonly createdAt: Date;
  readonly metadata: Metadata;
}
```

When a provider response carries only the destination id (Paystack's create
response, a Bachs payout list), the detail fields are the literal `"unknown"` and
only `code` is trustworthy. Fetch the recipient by code, or keep the object
returned when you created it — payouts are enriched with a destination lookup
where the provider supports one.

### BankCode

```ts
interface BankCode {
  readonly code: string;
  readonly name: string;
  readonly currency: Currency;
}
```

### CreateRecipientInput

```ts
interface CreateRecipientInput {
  readonly name: string;
  readonly accountNumber: string;
  readonly bankCode: string;
  readonly currency: Currency;
  /** Defaults to `"bank_account"`; `"mobile_money"` needs `phoneNumber`. */
  readonly type?: "bank_account" | "mobile_money";
  readonly phoneNumber?: string;
  readonly mobileProvider?: string;
  readonly accountName?: string;
  readonly bankName?: string;
  readonly scheme?: string;
  readonly routingNumber?: string;
  readonly sortCode?: string;
  readonly metadata?: Metadata;
}
```

Crypto destinations are not representable (`Currency` is ISO 4217), so they are
rejected rather than approximated. Paystack derives its country-specific
recipient type from the currency (`nuban`/`ghipss`/`basa`/`mobile_money`) and
fails locally for a pair it cannot express; Bachs takes the kind and the phone
number directly.

### InitiateTransferInput

```ts
interface InitiateTransferInput {
  /** Exactly one of `amount` and `quoteId` (a quote fixes both sides). */
  readonly amount?: Money;
  readonly recipientCode: string;
  readonly reference: string;
  readonly reason?: string;
  readonly currency: Currency;
  /** From `transfers.createQuote()`; providers without it answer `UnsupportedProviderError`. */
  readonly quoteId?: string;
  /** Account-number rails (Paystack: Kenya MPESA requires it). */
  readonly accountReference?: string;
  readonly correlationId?: string;
  readonly idempotencyKey?: string;
  readonly metadata?: Metadata;
}
```

`amount` XOR `quoteId` is enforced locally with `ValidationError` before any
request. Paystack requires `reference` to be 16-50 characters of lowercase
letters, digits, `-` or `_`; the SDK validates that locally and refuses the call
otherwise. Bachs limits it to 128 characters.

### TransferQuote / TransferQuoteInput

```ts
interface TransferQuoteInput {
  readonly fromCurrency: Currency;
  readonly toCurrency: Currency;
  readonly amount: Money;      // in fromCurrency
}

interface TransferQuote {
  readonly id: string;
  readonly providerId: Provider;
  readonly fromCurrency: Currency;
  readonly toCurrency: Currency;
  readonly fromAmount: Money;
  readonly toAmount: Money;
  readonly exchangeRate: string;
  readonly expiresAt?: Date;
}
```

`client.transfers.createQuote(input)` locks the rate for a cross-currency
payout (Bachs `POST /v1/payouts/quotes`). Pass the returned `id` as `quoteId` to
`initiate()` and omit `amount`.

### ResolveAccountResult

```ts
interface ResolveAccountResult {
  readonly accountName: string;
  readonly accountNumber: string;
  readonly bankId?: number; // provider-internal bank identifier
}
```

### HttpClient / HttpRequest / HttpResponse

```ts
interface HttpClient {
  send(request: HttpRequest): Promise<Result<HttpResponse, PaymentError>>;
}

interface HttpRequest {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly timeoutMs?: number;
  readonly isRetryable?: boolean;
  readonly correlationId?: string;
  readonly idempotencyKey?: string;
}

interface HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}
```

### Clock / IdGenerator

```ts
interface Clock {
  now(): Date;
}

interface IdGenerator {
  generate(): string;
}
```

### EventHandler / Unsubscribe

```ts
type EventHandler<T extends PaymentEventType = PaymentEventType> = (
  event: Extract<PaymentEvent, { type: T }>,
) => void | Promise<void>;

type Unsubscribe = () => void;
```

## Error Classes

All errors extend `PaymentError`:

| Error | HTTP | isRetryable | When |
|-------|------|-------------|------|
| `ConfigurationError` | — | No | Bad config at `createPaymentClient()` |
| `ValidationError` | 422 | No | Invalid input from app |
| `NetworkError` | 502 | Yes | HTTP failure, DNS, TLS |
| `TimeoutError` | 504 | Yes | Request timed out |
| `ProviderUnavailableError` | 502 | Yes | Provider 5xx after retries |
| `ProviderBadRequestError` | 400 | No | Provider 400 |
| `ProviderUnauthorizedError` | 401 | No | Provider 401/403 |
| `ProviderNotFoundError` | 404 | No | Provider 404 |
| `ProviderConflictError` | 409 | No | Provider 409 |
| `ProviderRateLimitError` | 429 | Yes | Provider 429 (`Retry-After` honoured, capped at 10 s) |
| `ProviderError` | varies | No | Unmapped provider status, including `3xx` (redirects are not followed) |
| `VerificationError` | 502 | Yes | Verification API call failed |
| `WebhookValidationError` | 401 | No | Invalid signature or body |
| `UnsupportedProviderError` | 501 | No | The configured provider does not implement the requested capability (catalog, subscriptions, customers, portal) |
| `RefundError` | 400 | No | Refund rejected by provider |
| `InternalError` | 500 | No | SDK bug — report it |

## Health

```ts
const health = await client.health();
// [{ healthy: true, latencyMs: 45, timestamp: Date }]
```
