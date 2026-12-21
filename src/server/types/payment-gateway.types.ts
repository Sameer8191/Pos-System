import "server-only";
export type CreatePaymentGatewayOrder = {
  /** Integer amount in the smallest currency unit (paise for INR). */
  amount: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
};

export type PaymentGatewayOrder = {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
};

export type PaymentGateway = {
  createOrder(input: CreatePaymentGatewayOrder): Promise<PaymentGatewayOrder>;
  verifyPaymentSignature(input: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean;
};

export type RazorpayWebhookEvent = {
  event: string;
  contains?: string[];
  payload: Record<string, unknown>;
  created_at?: number;
};

export type VerifiedRazorpayWebhook = {
  eventId: string;
  event: RazorpayWebhookEvent;
};
