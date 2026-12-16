import "server-only";
import { db, type DbClient, type Tx } from "../../prisma/db";
import type { Models } from "../../prisma/contract.d";
type Client = DbClient | Tx;
export type CreatePurchaseLineData = {
  tenantId: string;
  purchaseId: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: string;
  unitCost: number;
  taxRateBps?: number;
  taxAmount?: number;
  discountAmount?: number;
  lineTotal: number;
  receivedQuantity?: string;
};
export const createPurchaseLine = (
  data: CreatePurchaseLineData,
  client: Client = db,
) =>
  client.orm.public.PurchaseLine.create({
    ...data,
    taxRateBps: data.taxRateBps ?? 0,
    taxAmount: data.taxAmount ?? 0,
    discountAmount: data.discountAmount ?? 0,
    receivedQuantity: data.receivedQuantity ?? "0",
  });
export const createPurchaseLines = (
  items: CreatePurchaseLineData[],
  client: Client = db,
) => Promise.all(items.map((item) => createPurchaseLine(item, client)));
export const findPurchaseLineById = (
  id: string,
  tenantId: string,
  client: Client = db,
) => client.orm.public.PurchaseLine.whereUnique({ id, tenantId }).first();
export const findPurchaseLines = (
  purchaseId: string,
  tenantId: string,
  client: Client = db,
) =>
  client.orm.public.PurchaseLine.where({ purchaseId, tenantId })
    .orderBy([(line) => line.id.asc()])
    .all();
export const updatePurchaseLine = (
  id: string,
  tenantId: string,
  data: Partial<Omit<CreatePurchaseLineData, "tenantId" | "purchaseId">>,
  client: Client = db,
) => client.orm.public.PurchaseLine.whereUnique({ id, tenantId }).update(data);
export const deletePurchaseLines = (
  purchaseId: string,
  tenantId: string,
  client: Client = db,
) => client.orm.public.PurchaseLine.where({ purchaseId, tenantId }).deleteAll();
export type PurchaseLine = Models.public_PurchaseLine;
