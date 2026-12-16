import "server-only";

import AppError from "../../utils/error";

export type EmailMessage = {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
};

export type EmailSendResult = { messageId?: string };

/** Provider adapter contract; implement it for the email vendor selected by the app. */
export type EmailTransport = {
  send(message: EmailMessage): Promise<EmailSendResult>;
};

const validEmail = (value: string) =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const sendEmail = async (
  message: EmailMessage,
  transport: EmailTransport,
): Promise<EmailSendResult> => {
  const recipients = Array.isArray(message.to) ? message.to : [message.to];
  if (
    recipients.length === 0 ||
    recipients.some((email) => !validEmail(email))
  ) {
    throw new AppError("A valid email recipient is required", 400);
  }
  if (!message.subject.trim())
    throw new AppError("Email subject is required", 400);
  if (!message.text?.trim() && !message.html?.trim()) {
    throw new AppError("Email text or HTML content is required", 400);
  }
  if (message.replyTo && !validEmail(message.replyTo)) {
    throw new AppError("A valid reply-to address is required", 400);
  }

  return transport.send({ ...message, to: recipients });
};
