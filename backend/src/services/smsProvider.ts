/**
 * Backwards-compatible shim — the provider system now lives in src/providers/.
 *
 * - New code: import { providerForServer, resolveProvider } from "../providers/registry"
 *   and program against the NumberProvider interface (providers/types.ts).
 * - The old SmsProvider/sendCode API is gone: renting and code delivery now go
 *   through NumberProvider.rentNumber()/getSms() (see services/activations.ts
 *   and routes/numbers.ts). The simulated demo behaviour lives in
 *   providers/simulated.ts behind the same interface.
 */

export { SimulatedNumberProvider as SimulatedSmsProvider } from "../providers/simulated";
export { IckSmsProvider } from "../providers/icksms";
export { resolveProvider as getSmsProvider, resolveProvider } from "../providers/registry";
export type { NumberProvider as SmsProvider } from "../providers/types";
export { ProviderError } from "../providers/types";
