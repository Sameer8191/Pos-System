import "server-only";
import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "production" ? "info" : "debug"),
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "password", "passwordHash", "token", "refreshToken"],
    censor: "[REDACTED]",
  },
});

export const Logger = {
  info: (message: string) => logger.info(message),
  warn: (message: string) => logger.warn(message),
  debug: (message: string) => logger.debug(message),
  error: (message: unknown) => message instanceof Error
    ? logger.error({ err: message }, message.message)
    : logger.error({ value: message }, "Application error"),
};
