import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";
// ============================================
// Service worker configuration
// ============================================

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
};

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST ?? [],

  // Allow the new service worker to activate
  // without waiting for every old tab to close.
  skipWaiting: true,

  // Take control of open pages after activation.
  clientsClaim: true,

  // Navigation fallback for offline page loads.
  navigationPreload: true,

  // Use Serwist's default caching strategies.
  runtimeCaching: [...defaultCache],

  // Don't precache Next.js server-generated data.
  // These requests may contain user-specific data.
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

// ============================================
// Lifecycle events
// ============================================

serwist.addEventListeners();
