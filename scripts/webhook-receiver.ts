/**
 * Local receiver for real Bachs webhook deliveries.
 *
 * Writes every delivery (headers + raw body) to `webhook-deliveries.jsonl`, then
 * asks the SDK to verify and parse it — so a tunnel + one real event proves the
 * whole webhook contract end to end: header names, signature scheme, replay
 * window, and payload mapping.
 *
 * Run:
 *   BACHS_WEBHOOK_SECRET=whsec_... bun run scripts/webhook-receiver.ts
 *   cloudflared tunnel --url http://localhost:8787
 *   # register the resulting https URL as the endpoint, then trigger an event
 */
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { createPaymentClient } from "../src/public-api/client.js";

const PORT = Number(process.env["PORT"] ?? 8787);
const SECRET = process.env["BACHS_WEBHOOK_SECRET"];
const OUT = process.env["WEBHOOK_LOG"] ?? "webhook-deliveries.jsonl";

if (!SECRET) {
  console.error("BACHS_WEBHOOK_SECRET is not set (whsec_... from the endpoint you created).");
  process.exit(1);
}

const client = createPaymentClient({
  providers: { bachs: { secretKey: "sk_sandbox_unused", webhookSecret: SECRET } },
  defaultProvider: "bachs",
  logging: { level: "warn" },
});

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    void (async () => {
      const rawBody = Buffer.concat(chunks);
      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers[key] = value;
        else if (Array.isArray(value)) headers[key] = value.join(", ");
      }

      appendFileSync(
        OUT,
        `${JSON.stringify({
          receivedAt: new Date().toISOString(),
          method: req.method,
          url: req.url,
          headers,
          rawBody: rawBody.toString("utf8"),
        })}\n`,
      );

      const result = await client.webhooks.receive({ rawBody, headers });

      if (result.ok) {
        console.log(
          `✓ ${result.value.originalType} → ${result.value.type} (id=${result.value.id}, provider=${result.value.provider})`,
        );
        res.writeHead(200, { "content-type": "application/json" }).end('{"received":true}');
        return;
      }

      console.warn(`✗ rejected: ${result.error.message}`);
      console.warn(`  signature headers: ${JSON.stringify(
        Object.fromEntries(
          Object.entries(headers).filter(([key]) => key.toLowerCase().includes("signature")),
        ),
      )}`);
      res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: result.error.message }));
    })();
  });
});

server.listen(PORT, () => {
  console.log(`Webhook receiver listening on http://localhost:${PORT}`);
  console.log(`Deliveries are appended to ${OUT}`);
  console.log("Expose it with: cloudflared tunnel --url http://localhost:" + PORT);
});
