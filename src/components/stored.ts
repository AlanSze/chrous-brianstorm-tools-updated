"use client";

import { useCallback, useSyncExternalStore } from "react";

const EVENT = "chorus-storage";

function subscribe(callback: () => void) {
  const onChange = () => callback();
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function useStoredValue(key: string) {
  const value = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null,
  );
  const setValue = useCallback(
    (next: string | null) => {
      if (next == null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  return [value, setValue] as const;
}

/** Stable per-browser id so rejoining the same room cannot reset response caps. */
export function ensureClientKey() {
  const key = "chorus.client";
  const existing = localStorage.getItem(key);
  if (existing && existing.length >= 16) return existing;
  const minted =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  localStorage.setItem(key, minted);
  return minted;
}
