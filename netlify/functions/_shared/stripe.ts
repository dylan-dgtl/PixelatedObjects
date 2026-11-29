import Stripe from "stripe";
import { readEnv } from "../../../src/server/env";

export function stripeClient(): Stripe {
  const key = readEnv("STRIPE_SECRET_KEY");
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  return new Stripe(key, {
    apiVersion: "2026-11-18.endive",
  });
}
