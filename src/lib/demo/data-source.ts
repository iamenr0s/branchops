import type { PRDataSource } from "@/lib/data-source/types";
import { getDemoStore } from "@/lib/demo/store";

export class DemoDataSource implements PRDataSource {
  readonly mode = "demo" as const;

  async getViewer() {
    return getDemoStore().viewer;
  }

  async listOrganisations() {
    return getDemoStore().organisations;
  }

  async listRepositories() {
    return getDemoStore().repositories;
  }

  async listPullRequests() {
    return getDemoStore().pullRequests;
  }
}
