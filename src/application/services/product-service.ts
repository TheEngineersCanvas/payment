import type { Provider } from "../../domain/provider/provider.js";
import type { Logger } from "../ports/logger.js";
import type { Page } from "../ports/payment-provider.js";
import type {
  CreateProductInput,
  ProductListQuery,
  SubscriptionProvider,
  UpdateProductInput,
} from "../ports/subscription-provider.js";
import type { Product } from "../../domain/product/product.js";
import type { PaymentError } from "../../errors/payment-error.js";
import { err, type Result } from "../../shared/result/result.js";
import { unsupportedProviderError, type SubscriptionFacadeDeps } from "./subscription-facade-deps.js";

/**
 * Catalog facade. Products are the billing catalog: fixed, free, or
 * pay-what-you-want prices, optionally recurring.
 */
export class ProductService {
  private readonly providerId: Provider;
  private readonly products: SubscriptionProvider | undefined;
  private readonly logger: Logger;

  constructor(deps: SubscriptionFacadeDeps) {
    this.providerId = deps.providerId;
    this.products = deps.subscriptionProvider;
    this.logger = deps.logger;
  }

  async list(query: ProductListQuery = {}): Promise<Result<Page<Product>, PaymentError>> {
    if (!this.products) return err(unsupportedProviderError(this.providerId, "products"));
    this.logger.info("listing products", { provider: this.providerId, ...query });
    return this.products.listProducts(query);
  }

  async fetch(id: string): Promise<Result<Product, PaymentError>> {
    if (!this.products) return err(unsupportedProviderError(this.providerId, "products"));
    this.logger.info("fetching product", { provider: this.providerId, productId: id });
    return this.products.fetchProduct(id);
  }

  async create(input: CreateProductInput): Promise<Result<Product, PaymentError>> {
    if (!this.products) return err(unsupportedProviderError(this.providerId, "products"));
    this.logger.info("creating product", {
      provider: this.providerId,
      recurring: input.billingCycle !== undefined,
    });
    return this.products.createProduct(input);
  }

  async update(id: string, input: UpdateProductInput): Promise<Result<Product, PaymentError>> {
    if (!this.products) return err(unsupportedProviderError(this.providerId, "products"));
    this.logger.info("updating product", { provider: this.providerId, productId: id });
    return this.products.updateProduct(id, input);
  }

  /** Archived products stop selling but keep billing existing subscriptions. */
  async archive(id: string): Promise<Result<Product, PaymentError>> {
    if (!this.products) return err(unsupportedProviderError(this.providerId, "products"));
    this.logger.info("archiving product", { provider: this.providerId, productId: id });
    return this.products.archiveProduct(id);
  }

  async unarchive(id: string): Promise<Result<Product, PaymentError>> {
    if (!this.products) return err(unsupportedProviderError(this.providerId, "products"));
    this.logger.info("unarchiving product", { provider: this.providerId, productId: id });
    return this.products.unarchiveProduct(id);
  }
}
