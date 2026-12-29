import "server-only";

const required = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

const databaseUrl = required("DATABASE_URL");
const jwtSecret = required("JWT_SECRET");
if (Buffer.byteLength(jwtSecret, "utf8") < 32) {
  throw new Error("JWT_SECRET must be at least 32 bytes");
}
const accessTokenExpiresIn = process.env.ACCESS_TOKEN_EXPIRES_IN?.trim() || "15m";
if (!/^[1-9]\d*[smhd]$/.test(accessTokenExpiresIn)) {
  throw new Error("ACCESS_TOKEN_EXPIRES_IN must be a positive duration such as 15m or 1h");
}

export const validateTrustedProxyHops = (): number => {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (raw === undefined || raw === "") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("TRUSTED_PROXY_HOPS must be set to your deployment's trusted proxy count in production");
    }
    return 0;
  }
  if (!/^\d+$/.test(raw)) {
    throw new Error("TRUSTED_PROXY_HOPS must be a non-negative integer");
  }
  const hops = Number(raw);
  if (!Number.isSafeInteger(hops) || (process.env.NODE_ENV === "production" && hops < 1)) {
    throw new Error("TRUSTED_PROXY_HOPS must be a positive safe integer in production");
  }
  return hops;
};

export const env = Object.freeze({
  databaseUrl,
  jwtSecret,
  accessTokenExpiresIn,
});
