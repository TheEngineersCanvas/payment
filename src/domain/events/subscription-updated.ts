import type { EventBase } from "./event-base.js";
import type { Subscription } from "../subscription/subscription.js";

export interface SubscriptionUpdated extends EventBase {
  readonly type: "subscription.updated";
  readonly subscription: Subscription;
}
