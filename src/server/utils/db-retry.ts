import "server-only";
const RETRYABLE_CODES = new Set(["40001", "40P01", "23505", "P2034", "P2002"]);

const errorCode = (error: unknown): string | undefined => {
  const value = error as {
    code?: unknown;
    cause?: { code?: unknown };
  } | null;
  const code = value?.code ?? value?.cause?.code;
  return typeof code === "string" ? code : undefined;
};

export const withDbRetry = async <T>(
  operation: () => Promise<T>,
  attempts = 3,
): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const code = errorCode(error);
      if (
        !code ||
        !RETRYABLE_CODES.has(code) ||
        attempt >= attempts
      ) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, 25 * attempt + Math.random() * 25),
      );
    }
  }
};
