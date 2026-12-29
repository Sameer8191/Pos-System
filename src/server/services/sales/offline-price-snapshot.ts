import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../lib/env";

type PriceSnapshot = {
  tenantId: string;
  storeId: string;
  productId: string;
  unitPrice: number;
  taxRateBps: number;
  taxInclusive: boolean;
};

const digest = (snapshot: PriceSnapshot) => createHmac("sha256", env.jwtSecret)
  .update(JSON.stringify([snapshot.tenantId, snapshot.storeId, snapshot.productId, snapshot.unitPrice, snapshot.taxRateBps, snapshot.taxInclusive]))
  .digest("hex");

export const signOfflinePriceSnapshot = (snapshot: PriceSnapshot) => digest(snapshot);

export const verifyOfflinePriceSnapshot = (snapshot: PriceSnapshot, proof: string) => {
  if (!/^[a-f0-9]{64}$/i.test(proof)) return false;
  const expected = Buffer.from(digest(snapshot), "hex");
  const supplied = Buffer.from(proof, "hex");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
};
