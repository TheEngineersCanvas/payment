import type { Provider } from "../../domain/provider/provider.js";
import type { Logger } from "../ports/logger.js";
import type { Page } from "../ports/payment-provider.js";
import type {
  CreateCustomerInput,
  CustomerListQuery,
  SubscriptionProvider,
  UpdateCustomerInput,
} from "../ports/subscription-provider.js";
import type { Customer } from "../../domain/customer/customer.js";
import type { PortalSession } from "../../domain/customer/portal-session.js";
import type { PaymentError } from "../../errors/payment-error.js";
import { err, type Result } from "../../shared/result/result.js";
import { unsupportedProviderError, type SubscriptionFacadeDeps } from "./subscription-facade-deps.js";

/**
 * Billing-customer facade. A customer groups a buyer's payments,
 * subscriptions, and saved payment methods.
 */
export class CustomerService {
  private readonly providerId: Provider;
  private readonly customers: SubscriptionProvider | undefined;
  private readonly logger: Logger;

  constructor(deps: SubscriptionFacadeDeps) {
    this.providerId = deps.providerId;
    this.customers = deps.subscriptionProvider;
    this.logger = deps.logger;
  }

  async list(query: CustomerListQuery = {}): Promise<Result<Page<Customer>, PaymentError>> {
    if (!this.customers) return err(unsupportedProviderError(this.providerId, "customers"));
    this.logger.info("listing customers", { provider: this.providerId, ...query });
    return this.customers.listCustomers(query);
  }

  async fetch(id: string): Promise<Result<Customer, PaymentError>> {
    if (!this.customers) return err(unsupportedProviderError(this.providerId, "customers"));
    this.logger.info("fetching customer", { provider: this.providerId, customerId: id });
    return this.customers.fetchCustomer(id);
  }

  async create(input: CreateCustomerInput): Promise<Result<Customer, PaymentError>> {
    if (!this.customers) return err(unsupportedProviderError(this.providerId, "customers"));
    this.logger.info("creating customer", { provider: this.providerId });
    return this.customers.createCustomer(input);
  }

  async update(id: string, input: UpdateCustomerInput): Promise<Result<Customer, PaymentError>> {
    if (!this.customers) return err(unsupportedProviderError(this.providerId, "customers"));
    this.logger.info("updating customer", { provider: this.providerId, customerId: id });
    return this.customers.updateCustomer(id, input);
  }

  /**
   * Mints a short-lived, pre-authenticated portal URL for one customer.
   *
   * The URL is a credential. It is deliberately not logged, and callers must
   * not cache or persist it — mint a fresh session per request.
   */
  async createPortalSession(customerId: string): Promise<Result<PortalSession, PaymentError>> {
    if (!this.customers) return err(unsupportedProviderError(this.providerId, "the customer portal"));
    this.logger.info("creating customer portal session", {
      provider: this.providerId,
      customerId,
    });
    return this.customers.createPortalSession(customerId);
  }
}
