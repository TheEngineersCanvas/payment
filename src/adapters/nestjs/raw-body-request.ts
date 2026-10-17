/**
 * Shape of an Express/Fastify request after `rawBody: true` is set on
 * `NestFactory.create()`.  Consumers *must* enable this option or the
 * built-in {@link WebhookController} will receive an empty body and
 * every webhook will be rejected.
 *
 * @see {@link WebhookController}
 */
export interface RawBodyRequest {
  /** Nest's raw body is a `Buffer`; typed as `Uint8Array` to avoid a Node types dependency. */
  readonly rawBody?: string | Uint8Array;
  readonly headers?: Record<string, string | readonly string[] | undefined>;
}
