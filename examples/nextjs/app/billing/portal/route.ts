/// <reference types="node" />

import { createPaymentClient } from "@theengineerscanvas/payment";
import { NextResponse } from "next/server";

const client = createPaymentClient({
  providers: {
    bachs: {
      secretKey: process.env.BACHS_SECRET_KEY!,
      webhookSecret: process.env.BACHS_WEBHOOK_SECRET!,
    },
  },
  defaultProvider: "bachs",
});

/**
 * Opens the hosted customer portal for the signed-in customer.
 *
 * SECURITY: derive the customer id from the authenticated session — never from
 * a query parameter, or any visitor could open another customer's billing page.
 * The portal URL returned by Bachs is a short-lived credential: redirect to it
 * and do not cache, log, or persist it.
 */
export async function GET(): Promise<NextResponse> {
  const customerId = await currentCustomerId();
  if (!customerId) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const result = await client.customers.createPortalSession(customerId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error.message }, { status: 502 });
  }

  return NextResponse.redirect(result.value.url, {
    headers: { "Cache-Control": "no-store" },
  });
}

/** Replace with your real session lookup (cookies, NextAuth, Clerk, ...). */
async function currentCustomerId(): Promise<string | undefined> {
  return process.env.DEMO_CUSTOMER_ID;
}
