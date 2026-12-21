"use client";

import { useEffect } from "react";

/** Registers the service worker (production only) so Tackboard can be installed as an app. */
export function RegisterSW() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
