import "server-only";

import AppError from "../../utils/error";

export type SmsMessage = {
  /** International format, for example +919876543210. */
  to: string;
  body: string;
};

export type SmsSendResult = { messageId?: string };

/** Provider adapter contract; implement it for the SMS vendor selected by the app. */
export type SmsTransport = {
  send(message: SmsMessage): Promise<SmsSendResult>;
};

export const sendSms = async (
  message: SmsMessage,
  transport: SmsTransport,
): Promise<SmsSendResult> => {
  if (!/^\+[1-9]\d{7,14}$/.test(message.to)) {
    throw new AppError("SMS recipient must be a valid E.164 phone number", 400);
  }
  const body = message.body.trim();
  if (!body) throw new AppError("SMS message cannot be empty", 400);
  if (body.length > 1600)
    throw new AppError("SMS message cannot exceed 1600 characters", 400);

  return transport.send({ ...message, body });
};
