import { fileURLToPath } from "node:url";

export const AUTH_FILE = fileURLToPath(new URL(".auth/admin.json", import.meta.url));
// Override when running against a database whose admin was created with other credentials.
export const ADMIN = {
  username: process.env.E2E_ADMIN_USERNAME ?? "e2e-admin",
  password: process.env.E2E_ADMIN_PASSWORD ?? "e2e-admin-password",
};
