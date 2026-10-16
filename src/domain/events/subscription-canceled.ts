import type { EventBase } from "./event-base.js";
import type { Subscription } from "../subscription/subscription.js";

export interface SubscriptionCanceled extends EventBase {
  readonly type: "subscription.canceled";
  readonly subscription: Subscription;
}
