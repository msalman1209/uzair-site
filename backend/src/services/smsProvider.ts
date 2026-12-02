import { config } from "../config";
import { randomCode } from "../utils";

/**
 * SMS provider abstraction.
 *
 * A real provider (e.g. a virtual-number / SMS aggregator such as Twilio,
 * Vonage, 5sim, sms-activate, or a private SIM-farm API) would implement this
 * interface: rent a number for a service, then poll/webhook for the incoming
 * code. To connect one:
 *   1. Set SMS_PROVIDER to the provider name and SMS_PROVIDER_API_KEY in .env.
 *   2. Add a class below implementing SmsProvider (rentNumber + fetchCode),
 *      and wire it in getSmsProvider().
 *   3. Replace the simulated auto-delivery in routes/numbers.ts with the
 *      provider's polling/webhook.
 *
 * Until then, SimulatedSmsProvider generates a random 6-digit code locally —
 * no real phone number or SMS is ever sent. This is demo behaviour, labelled
 * as such everywhere it surfaces.
 */
export interface SmsProvider {
  name: string;
  /** "Deliver" a code for an activation. Simulated: random 6-digit code. */
  sendCode(activationId: string): Promise<string>;
}

export class SimulatedSmsProvider implements SmsProvider {
  name = "simulated";
  async sendCode(_activationId: string): Promise<string> {
    // Small delay so it feels like a network round-trip, not instant magic.
    await new Promise((r) => setTimeout(r, 300));
    return randomCode();
  }
}

// TODO(real provider): implement e.g. class RealSmsProvider implements SmsProvider
// using config.smsProviderApiKey, and select it here when
// config.smsProvider !== "simulated".
export function getSmsProvider(): SmsProvider {
  if (config.smsProvider !== "simulated") {
    console.warn(`[backend] SMS_PROVIDER=${config.smsProvider} is not implemented yet — falling back to the simulated provider. Add a RealSmsProvider in src/services/smsProvider.ts.`);
  }
  return new SimulatedSmsProvider();
}

export const smsProvider = getSmsProvider();
