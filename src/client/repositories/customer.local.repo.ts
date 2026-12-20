
import { localDb, type LocalCustomer } from "../db/local-db";

// ============================================
// Types
// ============================================

export type SaveLocalCustomerInput = LocalCustomer;

export type GetLocalCustomersOptions = {
  limit?: number;
};

// ============================================
// Save / Update customer
// ============================================

export async function saveLocalCustomer(
  customer: SaveLocalCustomerInput,
): Promise<void> {
  await localDb.customers.put(customer);
}

// ============================================
// Bulk save customers
// ============================================

export async function saveLocalCustomers(
  customers: SaveLocalCustomerInput[],
): Promise<void> {
  if (customers.length === 0) return;

  await localDb.customers.bulkPut(customers);
}

// ============================================
// Find customer by ID
// ============================================

export async function findLocalCustomerById(
  tenantId: string,
  storeId: string,
  customerId: string,
): Promise<LocalCustomer | undefined> {
  return localDb.customers
    .where("id")
    .equals(customerId)
    .filter(
      (customer) =>
        customer.tenantId === tenantId &&
        customer.storeId === storeId,
    )
    .first();
}

// ============================================
// Find customer by phone
// ============================================

export async function findLocalCustomerByPhone(
  tenantId: string,
  storeId: string,
  phone: string,
): Promise<LocalCustomer | undefined> {
  const normalizedPhone = phone.trim();

  if (!normalizedPhone) return undefined;

  return localDb.customers
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (customer) =>
        customer.storeId === storeId &&
        customer.phone === normalizedPhone,
    )
    .first();
}

// ============================================
// Find customer by email
// ============================================

export async function findLocalCustomerByEmail(
  tenantId: string,
  storeId: string,
  email: string,
): Promise<LocalCustomer | undefined> {
  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail) return undefined;

  return localDb.customers
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (customer) =>
        customer.storeId === storeId &&
        customer.email?.toLowerCase() === normalizedEmail,
    )
    .first();
}

// ============================================
// Get customers for a store
// ============================================

export async function findLocalCustomersByStore(
  tenantId: string,
  storeId: string,
  options: GetLocalCustomersOptions = {},
): Promise<LocalCustomer[]> {
  const { limit } = options;

  let query = localDb.customers
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (customer) => customer.storeId === storeId,
    );

  if (limit !== undefined) {
    query = query.limit(Math.max(0, limit));
  }

  return query.toArray();
}

// ============================================
// Search customers
// ============================================

export async function searchLocalCustomers(
  tenantId: string,
  storeId: string,
  searchTerm: string,
  limit = 50,
): Promise<LocalCustomer[]> {
  const term = searchTerm.trim().toLowerCase();

  if (!term || limit <= 0) return [];

  return localDb.customers
    .where("tenantId")
    .equals(tenantId)
    .filter((customer) => {
      if (customer.storeId !== storeId) {
        return false;
      }

      return (
        customer.name.toLowerCase().includes(term) ||
        customer.phone?.includes(term) === true ||
        customer.email?.toLowerCase().includes(term) === true
      );
    })
    .limit(limit)
    .toArray();
}

// ============================================
// Update customer
// ============================================

export async function updateLocalCustomer(
  tenantId: string,
  storeId: string,
  customerId: string,
  updates: Partial<
    Pick<LocalCustomer, "name" | "phone" | "email">
  >,
): Promise<number> {
  const customer = await findLocalCustomerById(
    tenantId,
    storeId,
    customerId,
  );

  if (!customer) return 0;

  const normalizedUpdates = {
    ...updates,
    ...(updates.name !== undefined
      ? { name: updates.name.trim() }
      : {}),
    ...(updates.phone !== undefined
      ? { phone: updates.phone?.trim() || null }
      : {}),
    ...(updates.email !== undefined
      ? { email: updates.email?.trim().toLowerCase() || null }
      : {}),
  };

  return localDb.customers.update(customerId, {
    ...normalizedUpdates,
    updatedAt: Date.now(),
  });
}

// ============================================
// Mark customer as synchronized
// ============================================

export async function markLocalCustomerAsSynced(
  tenantId: string,
  storeId: string,
  customerId: string,
): Promise<number> {
  const customer = await findLocalCustomerById(
    tenantId,
    storeId,
    customerId,
  );

  if (!customer) return 0;

  return localDb.customers.update(customerId, {
    syncedAt: Date.now(),
  });
}

// ============================================
// Delete local customer
// ============================================

export async function deleteLocalCustomer(
  tenantId: string,
  storeId: string,
  customerId: string,
): Promise<void> {
  await localDb.customers
    .where("id")
    .equals(customerId)
    .filter(
      (customer) =>
        customer.tenantId === tenantId &&
        customer.storeId === storeId,
    )
    .delete();
}

// ============================================
// Clear customers for a store
// ============================================

export async function clearLocalCustomersByStore(
  tenantId: string,
  storeId: string,
): Promise<void> {
  await localDb.customers
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (customer) => customer.storeId === storeId,
    )
    .delete();
}
