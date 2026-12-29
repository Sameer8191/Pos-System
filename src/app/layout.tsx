import type { Metadata } from "next";
import { SerwistProvider } from "@serwist/next/react";
import { SyncRuntime } from "@/src/client/sync/sync-runtime";
import "./globals.css";

export const metadata: Metadata = {
  title: "POS System — In Development",
  description: "I’m building the POS system. The product page will be ready soon.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">
        <SerwistProvider swUrl="/sw.js" disable={process.env.NODE_ENV !== "production"}>
          {children}
          <SyncRuntime />
        </SerwistProvider>
      </body>
    </html>
  );
}
