export const queryKeys = {
  pulls: () => ["pulls"] as const,
  prDetail: (id: string) => ["pr", id, "detail"] as const,
  prFiles: (id: string) => ["pr", id, "files"] as const,
  notifications: () => ["notifications"] as const,
};
