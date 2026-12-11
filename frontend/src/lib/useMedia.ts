import { useSyncExternalStore } from "react";

/** True while the media query matches (re-renders when it changes). False where matchMedia is unavailable. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (on) => {
      const mq = window.matchMedia?.(query);
      mq?.addEventListener?.("change", on);
      return () => mq?.removeEventListener?.("change", on);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}
