export interface WebhookVerifier {
  verify(rawBody: string | Uint8Array, signature: string): boolean;
}
