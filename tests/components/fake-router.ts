import { useSyncExternalStore } from "react";
import { vi } from "vitest";

/**
 * Stands in for Next's router: the URL (path and query) is a tiny store, so components that keep state in the
 * URL (filters, `?pr=`, the active page) really re-render when it changes. `replace`/`push` update it like the
 * real router. Use with: vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock)
 */
let path = "/";
let search = new URLSearchParams();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const navigate = (url: string) => {
  const [p, q = ""] = url.split("?");
  path = p || "/";
  search = new URLSearchParams(q);
  listeners.forEach((l) => l());
};

export const router = {
  /** Sets the query, staying on the current path. */
  setQuery(query: string) {
    navigate(`${path}?${query}`);
  },
  /** Sets the whole URL, e.g. "/settings/views" or "/?view=drafts". */
  setUrl: navigate,
  replace: vi.fn(navigate),
  push: vi.fn(navigate),
  refresh: vi.fn(),
};

export const navigationMock = {
  useSearchParams: () => useSyncExternalStore(subscribe, () => search),
  usePathname: () => useSyncExternalStore(subscribe, () => path),
  useRouter: () => ({ replace: router.replace, push: router.push, refresh: router.refresh }),
};
