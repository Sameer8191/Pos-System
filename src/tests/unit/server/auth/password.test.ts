import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { hashPassword, verifyPassword } from "../../../../server/auth/password";

describe("password utilities", () => {
  it("hashes and verifies a password without returning the plaintext", async () => {
    const hash = await hashPassword("correct horse battery staple");

    expect(hash).not.toBe("correct horse battery staple");
    await expect(
      verifyPassword("correct horse battery staple", hash),
    ).resolves.toBe(true);
    await expect(verifyPassword("incorrect password", hash)).resolves.toBe(
      false,
    );
  });

  it("rejects passwords that exceed bcrypt's 72-byte limit", async () => {
    const oversizedPassword = "é".repeat(37);

    await expect(hashPassword(oversizedPassword)).rejects.toThrow(
      "Password cannot exceed 72 bytes",
    );
    await expect(
      verifyPassword(oversizedPassword, "unused-hash"),
    ).resolves.toBe(false);
  });
});
