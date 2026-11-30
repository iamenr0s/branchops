import { SavedViewsSettings } from "@/components/views/saved-views-settings";

export const dynamic = "force-dynamic";

export default function SavedViewsPage() {
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-base font-semibold">Saved views</h1>
        <p className="text-sm text-muted-foreground">Rename or delete your saved views. Create one from the dashboard with “Save view”; open a saved view and change its filters to update it.</p>
      </div>
      <SavedViewsSettings />
    </div>
  );
}
