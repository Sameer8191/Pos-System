import "server-only";

const PREFIX = "pos";
const VERSION = "v1";

// Validate dynamic key segments to prevent malformed Redis keys.
const segment = (value: string): string => {
  const normalized = value.trim();

  if (!normalized) {
    throw new Error("Redis key segment cannot be empty");
  }

  // Escape separators (for example, the colons in IPv6 addresses) so each
  // value remains one Redis key segment.
  return encodeURIComponent(normalized);
};

// Build a consistent Redis key.
const buildKey = (...parts: string[]): string => {
  return [PREFIX, VERSION, ...parts.map(segment)].join(":");
};

export const redisKeys = {
  // Product cache
  products: {
    list: (tenantId: string, storeId: string) =>
      buildKey(tenantId, "products", storeId, "list"),

    detail: (tenantId: string, productId: string) =>
      buildKey(tenantId, "products", "detail", productId),
  },

  // Category cache
  categories: {
    list: (tenantId: string) =>
      buildKey(tenantId, "categories", "list"),
  },

  // Store settings
  settings: {
    tenant: (tenantId: string) =>
      buildKey(tenantId, "settings", "tenant"),

    store: (tenantId: string, storeId: string) =>
      buildKey(tenantId, "settings", "store", storeId),
  },

  // Customer cache
  customers: {
    detail: (tenantId: string, customerId: string) =>
      buildKey(tenantId, "customers", "detail", customerId),
  },

  // Inventory
  inventory: {
    stock: (tenantId: string, storeId: string, productId: string) =>
      buildKey(tenantId, "inventory", storeId, productId),
  },

  // Sessions
  sessions: {
    tenantUser: (tenantId: string, userId: string, sessionId: string) =>
      buildKey(tenantId, "sessions", userId, sessionId),

    // Sessions shared across tenants should use this explicitly global key.
    user: (userId: string, sessionId: string) =>
      buildKey("sessions", userId, sessionId),
  },

  // Idempotency
  idempotency: {
    key: (tenantId: string, key: string) =>
      buildKey(tenantId, "idempotency", key),
  },

  // Distributed locks
  locks: {
    resource: (tenantId: string, resource: string) =>
      buildKey(tenantId, "locks", resource),
  },

  // Rate limiting
  rateLimit: {
    tenantUser: (tenantId: string, userId: string, action: string) =>
      buildKey(tenantId, "rate-limit", "user", userId, action),

    tenantIp: (tenantId: string, ip: string, action: string) =>
      buildKey(tenantId, "rate-limit", "ip", ip, action),

    // These are global limits across tenants, useful for login and ingress.
    user: (userId: string, action: string) =>
      buildKey("rate-limit", "user", userId, action),

    ip: (ip: string, action: string) =>
      buildKey("rate-limit", "ip", ip, action),
  },

  // BullMQ queues
  queues: {
    tenantSales: (tenantId: string) => buildKey(tenantId, "queues", "sales"),
    tenantSync: (tenantId: string) => buildKey(tenantId, "queues", "sync"),
    tenantNotifications: (tenantId: string) =>
      buildKey(tenantId, "queues", "notifications"),

    // These queues are shared by all tenants.
    sales: () => buildKey("queues", "sales"),
    sync: () => buildKey("queues", "sync"),
    notifications: () => buildKey("queues", "notifications"),
  },
};
