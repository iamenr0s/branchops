// localStorage keys for per-browser UI preferences.
export const PREF_KEYS = {
  sidebarCollapsed: "prcc.sidebar.collapsed",
  density: "prcc.table.density",
  columns: "prcc.table.columns.v2",
  groupBy: "prcc.table.groupBy",
  pageSize: "prcc.table.pageSize",
  detailWidth: "prcc.detail.width",
} as const;

export type Density = "compact" | "comfortable";
