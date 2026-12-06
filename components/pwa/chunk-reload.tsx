"use client";

import { useEffect } from "react";

const KEY = "loanscope.chunk-reload";

/**
 * During a deploy, old and new versions of the app briefly run side by side:
 * a page from the new version can ask the old one for a script it does not
 * have. Reload once to get a consistent version (at most once a minute, so a
 * real problem cannot cause a reload loop).
 */
export function ChunkReload() {
  useEffect(() => {
    const isChunkError = (value: unknown) => {
      const text = value instanceof Error ? `${value.name} ${value.message}` : String(value ?? "");
      return /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(text);
    };
    const reloadOnce = () => {
      try {
        const last = Number(sessionStorage.getItem(KEY) ?? 0);
        if (Date.now() - last < 60_000) return;
        sessionStorage.setItem(KEY, String(Date.now()));
      } catch {
        return; // No storage: do not risk a loop.
      }
      window.location.reload();
    };
    const onError = (e: ErrorEvent) => isChunkError(e.error ?? e.message) && reloadOnce();
    const onRejection = (e: PromiseRejectionEvent) => isChunkError(e.reason) && reloadOnce();
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
