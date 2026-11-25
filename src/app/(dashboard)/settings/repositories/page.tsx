import { RepositorySettings } from "@/components/settings/repository-settings";
import { getDataSource } from "@/lib/data-source/factory";

export const dynamic = "force-dynamic";

export default async function RepositoriesSettingsPage() {
  const source = await getDataSource();
  const repositories = await source.listRepositories();
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-base font-semibold">Repositories</h1>
        <p className="text-sm text-muted-foreground">
          Choose which repositories appear on the dashboard, mark favourites, group them and set the importance used by prioritisation.
        </p>
      </div>
      <RepositorySettings repositories={repositories} simulated={source.mode === "demo"} />
    </div>
  );
}
