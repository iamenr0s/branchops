import { useSyncExternalStore } from "react";
import { vi } from "vitest";

/**
 * Stands in for Next's router: the URL query is a tiny store, so components that keep state in the URL
 * (filters, `?pr=`) really re-render when it changes. `replace`/`push` update it like the real router.
 * Use with: vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock)
 */
let search = new URLSearchParams();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const router = {
  setQuery(query: string) {
    search = new URLSearchParams(query);
    listeners.forEach((l) => l());
  },
  replace: vi.fn((url: string) => router.setQuery(url.split("?")[1] ?? "")),
  push: vi.fn((url: string) => router.setQuery(url.split("?")[1] ?? "")),
  refresh: vi.fn(),
};

export const navigationMock = {
  useSearchParams: () => useSyncExternalStore(subscribe, () => search),
  usePathname: () => "/",
  useRouter: () => ({ replace: router.replace, push: router.push, refresh: router.refresh }),
};
