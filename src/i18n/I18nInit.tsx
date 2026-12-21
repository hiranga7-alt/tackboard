"use client";
import { useEffect } from "react";
import { initI18n } from "./i18n";

/** Applies the saved language once the page has hydrated. */
export function I18nInit() {
  useEffect(() => {
    void initI18n();
  }, []);
  return null;
}
