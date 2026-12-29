import { validateTrustedProxyHops } from "./server/lib/env";

export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    validateTrustedProxyHops();
  }
}
