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

export const env = Object.freeze({
  databaseUrl,
  jwtSecret,
  accessTokenExpiresIn,
});
