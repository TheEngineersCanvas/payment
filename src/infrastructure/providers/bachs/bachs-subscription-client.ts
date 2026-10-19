import type { HttpClient, HttpRequest } from "../../../application/ports/http-client.js";
import type { ProviderDeps } from "../../../application/ports/provider-factory.js";
import type { Logger } from "../../../application/ports/logger.js";
import type { IdGenerator } from "../../../application/ports/id-generator.js";
import type { Page } from "../../../application/ports/payment-provider.js";
import type {
  CancelSubscriptionInput,
  CreateCustomerInput,
  CreateProductInput,
  CustomerListQuery,
  ProductListQuery,
  SubscriptionListQuery,
  SubscriptionProvider,
  UpdateCustomerInput,
  UpdateProductInput,
  UpdateSubscriptionInput,
} from "../../../application/ports/subscription-provider.js";
import type { Customer } from "../../../domain/customer/customer.js";
import type { PortalSession } from "../../../domain/customer/portal-session.js";
import type { Product } from "../../../domain/product/product.js";
import type { Subscription } from "../../../domain/subscription/subscription.js";
import { mapMapperError } from "../../../shared/errors/mapper-error.js";
import { resolveBachsPagination } from "./bachs-pagination.js";
import type { PaymentError } from "../../../errors/payment-error.js";
import { err, ok, type Result } from "../../../shared/result/result.js";
import type { BachsConnection } from "./bachs-connection.js";
import {
  buildBachsCancelSubscription,
  buildBachsCreateCustomer,
  buildBachsCreateProduct,
  buildBachsUpdateCustomer,
  buildBachsUpdateProduct,
  buildBachsUpdateSubscription,
  mapBachsCustomer,
  mapBachsCustomerListResponse,
  mapBachsPortalSession,
  mapBachsProduct,
  mapBachsProductListResponse,
  mapBachsSubscription,
  mapBachsSubscriptionListResponse,
} from "./bachs-subscription-mapper.js";
import type {
  BachsCustomerListResponse,
  BachsCustomerResponse,
  BachsPortalSessionResponse,
  BachsProductListResponse,
  BachsProductResponse,
  BachsSubscriptionListResponse,
  BachsSubscriptionResponse,
} from "./bachs-types.js";

/**
 * Catalog, subscription, customer, and portal operations for Bachs.
 *
 * Split out of `BachsAdapter` so the payment and billing surfaces stay
 * readable; the adapter delegates to this class, and both share one
 * `BachsConnection`.
 */
export class BachsSubscriptionClient implements SubscriptionProvider {
  private readonly httpClient: HttpClient;
  private readonly logger: Logger;
  private readonly idGenerator: IdGenerator;
  private readonly connection: BachsConnection;

  constructor(connection: BachsConnection, deps: ProviderDeps) {
    this.connection = connection;
    this.httpClient = deps.httpClient;
    this.logger = deps.logger;
    this.idGenerator = deps.idGenerator;
  }

  async listProducts(query: ProductListQuery): Promise<Result<Page<Product>, PaymentError>> {
    const { limit } = resolveBachsPagination({ perPage: query.limit, cursor: query.cursor });
    const params = new URLSearchParams({ limit: String(limit) });
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.includeArchived) params.set("include_archived", "true");

    this.logger.info("listing products", { provider: "bachs", query: params.toString() });

    const response = await this.request<BachsProductListResponse>(
      "GET",
      `/v1/products?${params.toString()}`,
      "list products response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsProductListResponse, "list products response")
      : response;
  }

  async fetchProduct(id: string): Promise<Result<Product, PaymentError>> {
    this.logger.info("fetching product", { provider: "bachs", productId: id });
    const response = await this.request<BachsProductResponse>(
      "GET",
      `/v1/products/${encodeURIComponent(id)}`,
      "fetch product response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsProduct, "product response")
      : response;
  }

  async createProduct(input: CreateProductInput): Promise<Result<Product, PaymentError>> {
    this.logger.info("creating product", { provider: "bachs", recurring: input.billingCycle !== undefined });
    const response = await this.request<BachsProductResponse>(
      "POST",
      "/v1/products",
      "create product response",
      buildBachsCreateProduct(input),
    );
    return response.ok
      ? this.mapped(response.value, mapBachsProduct, "product response")
      : response;
  }

  async updateProduct(id: string, input: UpdateProductInput): Promise<Result<Product, PaymentError>> {
    this.logger.info("updating product", { provider: "bachs", productId: id });
    const response = await this.request<BachsProductResponse>(
      "PATCH",
      `/v1/products/${encodeURIComponent(id)}`,
      "update product response",
      buildBachsUpdateProduct(input),
    );
    return response.ok
      ? this.mapped(response.value, mapBachsProduct, "product response")
      : response;
  }

  async archiveProduct(id: string): Promise<Result<Product, PaymentError>> {
    this.logger.info("archiving product", { provider: "bachs", productId: id });
    const response = await this.request<BachsProductResponse>(
      "POST",
      `/v1/products/${encodeURIComponent(id)}/archive`,
      "archive product response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsProduct, "product response")
      : response;
  }

  async unarchiveProduct(id: string): Promise<Result<Product, PaymentError>> {
    this.logger.info("unarchiving product", { provider: "bachs", productId: id });
    const response = await this.request<BachsProductResponse>(
      "POST",
      `/v1/products/${encodeURIComponent(id)}/unarchive`,
      "unarchive product response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsProduct, "product response")
      : response;
  }

  async listSubscriptions(query: SubscriptionListQuery): Promise<Result<Page<Subscription>, PaymentError>> {
    const { limit, offset } = resolveBachsPagination({ page: query.page, perPage: query.limit });
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (query.customerId) params.set("customer_id", query.customerId);
    if (query.status) params.set("status", query.status);

    this.logger.info("listing subscriptions", { provider: "bachs", query: params.toString() });

    const response = await this.request<BachsSubscriptionListResponse>(
      "GET",
      `/v1/subscriptions?${params.toString()}`,
      "list subscriptions response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsSubscriptionListResponse, "list subscriptions response")
      : response;
  }

  async fetchSubscription(id: string): Promise<Result<Subscription, PaymentError>> {
    this.logger.info("fetching subscription", { provider: "bachs", subscriptionId: id });
    const response = await this.request<BachsSubscriptionResponse>(
      "GET",
      `/v1/subscriptions/${encodeURIComponent(id)}`,
      "fetch subscription response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsSubscription, "subscription response")
      : response;
  }

  async updateSubscription(
    id: string,
    input: UpdateSubscriptionInput,
  ): Promise<Result<Subscription, PaymentError>> {
    this.logger.info("updating subscription", { provider: "bachs", subscriptionId: id });
    const response = await this.request<BachsSubscriptionResponse>(
      "PATCH",
      `/v1/subscriptions/${encodeURIComponent(id)}`,
      "update subscription response",
      buildBachsUpdateSubscription(input),
    );
    return response.ok
      ? this.mapped(response.value, mapBachsSubscription, "subscription response")
      : response;
  }

  async cancelSubscription(
    id: string,
    input: CancelSubscriptionInput,
  ): Promise<Result<Subscription, PaymentError>> {
    this.logger.info("canceling subscription", {
      provider: "bachs",
      subscriptionId: id,
      atPeriodEnd: input.atPeriodEnd ?? false,
    });
    const response = await this.request<BachsSubscriptionResponse>(
      "DELETE",
      `/v1/subscriptions/${encodeURIComponent(id)}`,
      "cancel subscription response",
      buildBachsCancelSubscription(input),
    );
    return response.ok
      ? this.mapped(response.value, mapBachsSubscription, "subscription response")
      : response;
  }

  async listCustomers(query: CustomerListQuery): Promise<Result<Page<Customer>, PaymentError>> {
    const { limit, offset } = resolveBachsPagination({ page: query.page, perPage: query.limit });
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (query.search) params.set("search", query.search);

    this.logger.info("listing customers", { provider: "bachs", query: params.toString() });

    const response = await this.request<BachsCustomerListResponse>(
      "GET",
      `/v1/customers?${params.toString()}`,
      "list customers response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsCustomerListResponse, "list customers response")
      : response;
  }

  async fetchCustomer(id: string): Promise<Result<Customer, PaymentError>> {
    this.logger.info("fetching customer", { provider: "bachs", customerId: id });
    const response = await this.request<BachsCustomerResponse>(
      "GET",
      `/v1/customers/${encodeURIComponent(id)}`,
      "fetch customer response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsCustomer, "customer response")
      : response;
  }

  async createCustomer(input: CreateCustomerInput): Promise<Result<Customer, PaymentError>> {
    this.logger.info("creating customer", { provider: "bachs" });
    const response = await this.request<BachsCustomerResponse>(
      "POST",
      "/v1/customers",
      "create customer response",
      buildBachsCreateCustomer(input),
    );
    return response.ok
      ? this.mapped(response.value, mapBachsCustomer, "customer response")
      : response;
  }

  async updateCustomer(id: string, input: UpdateCustomerInput): Promise<Result<Customer, PaymentError>> {
    this.logger.info("updating customer", { provider: "bachs", customerId: id });
    const response = await this.request<BachsCustomerResponse>(
      "PATCH",
      `/v1/customers/${encodeURIComponent(id)}`,
      "update customer response",
      buildBachsUpdateCustomer(input),
    );
    return response.ok
      ? this.mapped(response.value, mapBachsCustomer, "customer response")
      : response;
  }

  async createPortalSession(customerId: string): Promise<Result<PortalSession, PaymentError>> {
    // The returned URL is a credential: log the request, never the response.
    this.logger.info("creating customer portal session", { provider: "bachs", customerId });
    const response = await this.request<BachsPortalSessionResponse>(
      "POST",
      `/v1/customers/${encodeURIComponent(customerId)}/portal-sessions`,
      "create portal session response",
    );
    return response.ok
      ? this.mapped(response.value, mapBachsPortalSession, "create portal session response")
      : response;
  }

  private mapped<T, U>(
    value: T,
    mapper: (value: T) => U,
    context: string,
  ): Result<U, PaymentError> {
    try {
      return ok(mapper(value));
    } catch (e) {
      return err(mapMapperError(e, { provider: "bachs", context }));
    }
  }

  private async request<T>(
    method: HttpRequest["method"],
    path: string,
    context: string,
    body?: unknown,
  ): Promise<Result<T, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const result = await this.httpClient.send({
      method,
      url: `${this.connection.baseUrl}${path}`,
      headers: { Authorization: `Bearer ${this.connection.secretKey}` },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      return ok(JSON.parse(result.value.body) as T);
    } catch (e) {
      return err(mapMapperError(e, { provider: "bachs", context }));
    }
  }
}
