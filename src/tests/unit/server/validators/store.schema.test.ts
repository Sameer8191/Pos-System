import { describe, expect, it } from "vitest";
import { updateStoreSchema } from "../../../../server/validators/core/store.schema";

describe("store update schema", () => {
  it("allows nullable model fields to be cleared explicitly", () => {
    expect(
      updateStoreSchema.parse({
        gstin: null,
        addressLine1: null,
        phone: null,
      }),
    ).toEqual({
      gstin: null,
      addressLine1: null,
      phone: null,
    });
  });

  it("rejects updates that normalize to no defined values", () => {
    expect(updateStoreSchema.safeParse({ gstin: " " }).success).toBe(false);
    expect(updateStoreSchema.safeParse({}).success).toBe(false);
  });
});
