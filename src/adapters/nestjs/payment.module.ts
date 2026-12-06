import {
  Controller,
  Inject,
  Module,
  Logger,
  UseGuards,
  type LoggerService,
  type DynamicModule,
  type FactoryProvider,
  type ModuleMetadata,
  type ValueProvider,
} from "@nestjs/common";
import {
  createPaymentClient,
  type PaymentClient,
  type PaymentClientConfig,
} from "../../public-api/index.js";
import { TEC_PAYMENT_CLIENT, DEFAULT_WEBHOOK_PATH } from "./constants.js";
import { PaymentService } from "./payment.service.js";
import { WebhookController } from "./webhook.controller.js";
import {
  WebhookRateLimitGuard,
  WEBHOOK_RATE_LIMIT_OPTIONS,
  type WebhookRateLimitOptions,
} from "./webhook-rate-limit.guard.js";

export { TEC_PAYMENT_CLIENT, DEFAULT_WEBHOOK_PATH } from "./constants.js";

const WEBHOOK_LOGGER = "TEC_PAYMENT_WEBHOOK_LOGGER";

/**
 * Options for {@link PaymentModule.forRoot}.
 */
export interface PaymentModuleOptions {
  /**
   * Whether the built-in {@link WebhookController} is registered.
   *
   * Set to `false` when you need a custom webhook path. Register your
   * own subclass of {@link WebhookController} with a different
   * `@Controller()` decorator instead.
   *
   * @default true
   */
  registerWebhookController?: boolean;

  /**
   * Path prefix for the built-in webhook controller.
   *
   * Only used when {@link registerWebhookController} is not `false`.
   *
   * @default "webhooks/payment"
   */
  webhookPath?: string;

  /**
   * Rate limiting for the built-in webhook controller.
   *
   * When provided, a zero-dependency in-memory fixed-window limiter is
   * applied per `req.ip`, rejecting excess requests with `429`.
   *
   * @remarks
   * State is per-process. Multi-instance deployments should rate limit
   * at the reverse proxy instead.
   */
  rateLimit?: WebhookRateLimitOptions;
}

/**
 * Async options for {@link PaymentModule.forRootAsync}.
 */
export interface PaymentModuleAsyncOptions
  extends Pick<ModuleMetadata, "imports"> {
  /**
   * Factory returning a {@link PaymentClientConfig}, typically resolving
   * secrets from `ConfigService` or a similar async provider.
   */
  useFactory: (...args: any[]) => PaymentClientConfig | Promise<PaymentClientConfig>;
  /**
   * Injection tokens passed to `useFactory`.
   */
  inject?: FactoryProvider["inject"];
  /**
   * @inheritdoc
   *
   * @default true
   */
  registerWebhookController?: boolean;

  /**
   * Path prefix for the built-in webhook controller.
   *
   * @default "webhooks/payment"
   */
  webhookPath?: string;

  /**
   * @inheritdoc PaymentModuleOptions.rateLimit
   */
  rateLimit?: WebhookRateLimitOptions;
}

/**
 * Factory providers instantiate service and controller classes explicitly
 * rather than relying on Nest's decorator-based DI.  This keeps the adapter
 * compatible with build tools (esbuild / vitest) that do not emit
 * `design:paramtypes` metadata.  In a project with `emitDecoratorMetadata`
 * enabled (e.g. a Nest CLI scaffold), switching to class providers is safe.
 */

function createPaymentClientFactory(
  config: PaymentClientConfig,
): FactoryProvider["useFactory"] {
  return () => createPaymentClient(config);
}

function createAsyncPaymentClientFactory(
  options: PaymentModuleAsyncOptions,
): FactoryProvider["useFactory"] {
  return async (...args: any[]) => {
    const config = await options.useFactory(...args);
    return createPaymentClient(config);
  };
}

const EXPORTED_PROVIDERS = [TEC_PAYMENT_CLIENT, PaymentService];

function createWebhookControllerClass(
  path: string,
  rateLimit?: WebhookRateLimitOptions,
): typeof WebhookController {
  @Controller(path)
  class DynamicWebhookController extends WebhookController {
    constructor(@Inject(TEC_PAYMENT_CLIENT) client: PaymentClient) {
      super(client);
    }
  }

  if (rateLimit) {
    UseGuards(WebhookRateLimitGuard)(DynamicWebhookController);
  }

  return DynamicWebhookController as typeof WebhookController;
}

function buildWebhookProviders(
  clientFactory: FactoryProvider["useFactory"],
  path: string,
  rateLimit?: WebhookRateLimitOptions,
): { providers: Array<FactoryProvider | ValueProvider>; controllerClass: typeof WebhookController } {
  const controllerClass =
    path !== DEFAULT_WEBHOOK_PATH || rateLimit !== undefined
      ? createWebhookControllerClass(path, rateLimit)
      : WebhookController;

  const providers: Array<FactoryProvider | ValueProvider> = [
    {
      provide: WEBHOOK_LOGGER,
      useFactory: () => new Logger("WebhookController"),
    },
    {
      provide: controllerClass,
      useFactory: (client: PaymentClient, logger: LoggerService) =>
        new controllerClass(client, logger),
      inject: [TEC_PAYMENT_CLIENT, WEBHOOK_LOGGER],
    },
  ];

  if (rateLimit) {
    providers.push({
      provide: WEBHOOK_RATE_LIMIT_OPTIONS,
      useValue: rateLimit,
    } satisfies ValueProvider);
  }

  return { providers, controllerClass };
}

/**
 * NestJS dynamic module integrating `@theengineerscanvas/payment` into the DI container.
 *
 * Registers {@link PaymentService} and the raw {@link PaymentClient}
 * behind the {@link TEC_PAYMENT_CLIENT} injection token.  The built-in
 * {@link WebhookController} is registered at
 * {@link DEFAULT_WEBHOOK_PATH} unless opted out.
 *
 * **Static configuration:**
 *
 * ```ts
 * PaymentModule.forRoot({
 *   providers: { paystack: { secretKey: "sk_..." } },
 *   defaultProvider: "paystack",
 * });
 * ```
 *
 * **Async configuration (e.g. from ConfigService):**
 *
 * ```ts
 * PaymentModule.forRootAsync({
 *   imports: [ConfigModule],
 *   useFactory: (config: ConfigService) => ({
 *     providers: { paystack: { secretKey: config.get("PAYSTACK_KEY")! } },
 *   }),
 *   inject: [ConfigService],
 * });
 * ```
 *
 * **Opting out of the built-in webhook controller:**
 *
 * ```ts
 * PaymentModule.forRoot(config, { registerWebhookController: false });
 * ```
 */
@Module({})
export class PaymentModule {
  /**
   * Registers a {@link PaymentClient} synchronously from a static
   * {@link PaymentClientConfig}.
   */
  static forRoot(
    config: PaymentClientConfig,
    options?: PaymentModuleOptions,
  ): DynamicModule {
    const shouldRegisterController =
      options?.registerWebhookController === undefined
        ? true
        : options.registerWebhookController;

    const webhookPath = options?.webhookPath ?? DEFAULT_WEBHOOK_PATH;
    const rateLimit = options?.rateLimit;

    const providers: Array<FactoryProvider | ValueProvider> = [
      {
        provide: TEC_PAYMENT_CLIENT,
        useFactory: createPaymentClientFactory(config),
      },
      {
        provide: PaymentService,
        useFactory: (client: PaymentClient) => new PaymentService(client),
        inject: [TEC_PAYMENT_CLIENT],
      },
    ];

    const controllers: Array<{ new (...args: any[]): unknown }> = [];
    if (shouldRegisterController) {
      const built = buildWebhookProviders(
        createPaymentClientFactory(config),
        webhookPath,
        rateLimit,
      );
      providers.push(...built.providers);
      controllers.push(built.controllerClass);
    }

    return {
      module: PaymentModule,
      providers,
      exports: [...EXPORTED_PROVIDERS],
      controllers,
    };
  }

  /**
   * Registers a {@link PaymentClient} asynchronously, typically
   * pulling secrets from `ConfigService` or a similar provider.
   */
  static forRootAsync(options: PaymentModuleAsyncOptions): DynamicModule {
    const shouldRegisterController =
      options.registerWebhookController === undefined
        ? true
        : options.registerWebhookController;

    const webhookPath = options.webhookPath ?? DEFAULT_WEBHOOK_PATH;
    const rateLimit = options.rateLimit;

    const providers: Array<FactoryProvider | ValueProvider> = [
      {
        provide: TEC_PAYMENT_CLIENT,
        useFactory: createAsyncPaymentClientFactory(options),
        inject: options.inject ?? [],
      },
      {
        provide: PaymentService,
        useFactory: (client: PaymentClient) => new PaymentService(client),
        inject: [TEC_PAYMENT_CLIENT],
      },
    ];

    const controllers: Array<{ new (...args: any[]): unknown }> = [];
    if (shouldRegisterController) {
      const built = buildWebhookProviders(
        createAsyncPaymentClientFactory(options),
        webhookPath,
        rateLimit,
      );
      providers.push(...built.providers);
      controllers.push(built.controllerClass);
    }

    return {
      module: PaymentModule,
      imports: [...(options.imports ?? [])],
      providers,
      exports: [...EXPORTED_PROVIDERS],
      controllers,
    };
  }
}
