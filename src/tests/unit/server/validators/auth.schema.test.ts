import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registrationSchema,
  resetPasswordSchema,
} from "../../../../server/validators/core/auth.schema";

describe("authentication schemas", () => {
  it("normalizes registration and login email addresses", () => {
    expect(
      registrationSchema.parse({
        name: "  Alex Doe ",
        email: "ALEX@EXAMPLE.COM",
        password: "secure-password",
      }),
    ).toEqual({
      name: "Alex Doe",
      email: "alex@example.com",
      password: "secure-password",
    });
    expect(
      loginSchema.parse({ email: "USER@example.com", password: "secret" }).email,
    ).toBe("user@example.com");
    expect(
      registrationSchema.safeParse({
        name: "Alex Doe",
        email: " alex@example.com ",
        password: "secure-password",
      }).success,
    ).toBe(false);
    expect(forgotPasswordSchema.safeParse({ email: "bad-address" }).success).toBe(
      false,
    );
  });

  it("enforces minimum password length and the bcrypt byte limit", () => {
    expect(
      registrationSchema.safeParse({
        name: "Al",
        email: "al@example.com",
        password: "short",
      }).success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({
        email: "al@example.com",
        password: "é".repeat(37),
      }).success,
    ).toBe(false);
  });

  it("requires matching and changed passwords for reset and change flows", () => {
    expect(
      resetPasswordSchema.safeParse({
        token: "reset",
        password: "new-password",
        confirmPassword: "different",
      }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "same-password",
        newPassword: "same-password",
        confirmPassword: "same-password",
      }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "old-password",
        newPassword: "new-password",
        confirmPassword: "new-password",
      }).success,
    ).toBe(true);
  });
});
