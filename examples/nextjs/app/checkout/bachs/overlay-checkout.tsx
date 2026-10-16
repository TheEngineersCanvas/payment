"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Overlay checkout with bachs.js.
 *
 * The hosted checkout opens in a modal on your page; card data never touches
 * your DOM (the iframe is origin-locked to `checkout.bachs.io`). Fulfilment
 * still happens on the webhook — the completion events here are for UI only.
 *
 * The `checkoutUrl` comes from a server action
 * (see `app/checkout/bachs/actions.ts`) — never build it in the browser.
 */

interface BachsCheckoutEvent {
  readonly type: string;
  readonly data?: Readonly<Record<string, unknown>>;
}

interface BachsGlobal {
  Initialize(options: {
    baseUrl?: string;
    onEvent?: (event: BachsCheckoutEvent) => void;
  }): BachsGlobal;
  Checkout: {
    open(args: {
      checkoutUrl: string;
      onEvent?: (event: BachsCheckoutEvent) => void;
      options?: { showCloseButton?: boolean; autoCloseOnComplete?: boolean };
    }): Promise<void>;
    close(): void;
    isOpen(): boolean;
  };
}

declare global {
  interface Window {
    Bachs?: BachsGlobal;
  }
}

const SCRIPT_URL = "https://checkout.bachs.io/bachs.js";

function loadBachs(): Promise<BachsGlobal> {
  if (window.Bachs) return Promise.resolve(window.Bachs);

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`);
    const script = existing ?? document.createElement("script");

    script.addEventListener("load", () => {
      if (window.Bachs) resolve(window.Bachs);
      else reject(new Error("bachs.js loaded but the Bachs global is missing"));
    });
    script.addEventListener("error", () => reject(new Error("Failed to load bachs.js")));

    if (!existing) {
      script.src = SCRIPT_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

type OverlayState = "loading" | "ready" | "open" | "completed" | "failed" | "error";

export function OverlayCheckoutButton({
  checkoutUrl,
  label = "Pay now",
}: {
  readonly checkoutUrl: string;
  readonly label?: string;
}) {
  const [state, setState] = useState<OverlayState>("loading");
  const [message, setMessage] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    loadBachs()
      .then((Bachs) => {
        if (cancelled) return;
        Bachs.Initialize({
          baseUrl: "https://checkout.bachs.io",
          onEvent: (event) => {
            // UI only. Grant access from the webhook, not from here.
            if (event.type === "checkout.completed") setState("completed");
            if (event.type === "checkout.failed") setState("failed");
            if (event.type === "checkout.error") {
              setState("error");
              setMessage(String(event.data?.message ?? "Checkout error"));
            }
          },
        });
        setState("ready");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState("error");
        setMessage(error instanceof Error ? error.message : String(error));
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const open = useCallback(async () => {
    const Bachs = window.Bachs;
    if (!Bachs) return;
    setState("open");
    try {
      await Bachs.Checkout.open({ checkoutUrl, options: { autoCloseOnComplete: true } });
    } catch (error: unknown) {
      setState("error");
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }, [checkoutUrl]);

  return (
    <div>
      <button type="button" onClick={open} disabled={state === "loading" || state === "open"}>
        {state === "loading" ? "Loading checkout…" : state === "open" ? "Checkout open" : label}
      </button>
      {state === "completed" && <p>Payment received — your account updates as soon as the webhook lands.</p>}
      {state === "failed" && <p>Payment failed. You can try again.</p>}
      {state === "error" && <p>Something went wrong: {message}</p>}
    </div>
  );
}
