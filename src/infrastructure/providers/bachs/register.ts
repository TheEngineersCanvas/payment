import { registerProvider } from "../provider-factory.js";
import { BachsAdapter } from "./bachs-adapter.js";
import type { Provider } from "../../../domain/provider/provider.js";

const BACHS_ID: Provider = "bachs" as Provider;

registerProvider(BACHS_ID, (config, deps) => new BachsAdapter(config, deps));
