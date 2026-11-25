import { generateDemoData, type DemoDataset } from "@/lib/demo/generator";

// shortcut: one in-memory demo store per server process, shared by all visitors and reset on restart;
// fine for a demo, upgrade to per-session stores if demo mode is ever exposed publicly with many users.
const globalStore = globalThis as unknown as { __prccDemoStore?: DemoDataset };

export function getDemoStore(): DemoDataset {
  globalStore.__prccDemoStore ??= generateDemoData(new Date());
  return globalStore.__prccDemoStore;
}

export function resetDemoStore(): DemoDataset {
  globalStore.__prccDemoStore = generateDemoData(new Date());
  return globalStore.__prccDemoStore;
}
