"use client";

import { GitBranch, X } from "lucide-react";
import { useState } from "react";
import { AgeFilter } from "@/components/filters/age-filter";
import { MultiSelectFilter, type FilterOption } from "@/components/filters/multi-select-filter";
import { TriStateFilter } from "@/components/filters/tri-state-filter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { activeFilterCount } from "@/lib/filters/apply";
import type { Facets } from "@/lib/filters/facets";
import { CI_DISPLAY, READINESS_DISPLAY, REVIEW_DISPLAY } from "@/lib/pr/display";
import { CI_VALUES, DEFAULT_FILTERS, READINESS_VALUES, REVIEW_VALUES, type FilterState } from "@/lib/validation/filters";

const opts = (values: string[]): FilterOption[] => values.map((v) => ({ value: v, label: v }));

export function FilterBar({ filters, facets, onChange }: { filters: FilterState; facets: Facets; onChange: (f: FilterState) => void }) {
  const patch = (p: Partial<FilterState>) => onChange({ ...filters, ...p });
  const [branchDraft, setBranchDraft] = useState<string | null>(null);
  if (branchDraft !== null && branchDraft === filters.branch) setBranchDraft(null);
  const branch = branchDraft ?? filters.branch;
  const active = activeFilterCount(filters);

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Filters">
      <MultiSelectFilter label="Organisation" options={opts(facets.orgs)} selected={filters.orgs} onChange={(orgs) => patch({ orgs })} />
      <MultiSelectFilter label="Repository" options={opts(facets.repos)} selected={filters.repos} onChange={(repos) => patch({ repos })} />
      <MultiSelectFilter label="Author" options={opts(facets.authors)} selected={filters.authors} onChange={(authors) => patch({ authors })} />
      <MultiSelectFilter label="Reviewer" options={opts(facets.reviewers)} selected={filters.reviewers} onChange={(reviewers) => patch({ reviewers })} />
      <MultiSelectFilter label="Label" options={opts(facets.labels)} selected={filters.labels} onChange={(labels) => patch({ labels })} />
      <MultiSelectFilter
        label="Review"
        searchable={false}
        options={REVIEW_VALUES.map((v) => ({ value: v, label: REVIEW_DISPLAY[v].label }))}
        selected={filters.review}
        onChange={(v) => patch({ review: v as FilterState["review"] })}
      />
      <MultiSelectFilter
        label="CI"
        searchable={false}
        options={CI_VALUES.map((v) => ({ value: v, label: CI_DISPLAY[v].label }))}
        selected={filters.ci}
        onChange={(v) => patch({ ci: v as FilterState["ci"] })}
      />
      <MultiSelectFilter
        label="Readiness"
        searchable={false}
        options={READINESS_VALUES.map((v) => ({ value: v, label: READINESS_DISPLAY[v].label }))}
        selected={filters.readiness}
        onChange={(v) => patch({ readiness: v as FilterState["readiness"] })}
      />
      <div className="relative">
        <GitBranch className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={branch}
          onChange={(e) => {
            setBranchDraft(e.target.value);
            patch({ branch: e.target.value.slice(0, 200) });
          }}
          placeholder="Branch"
          aria-label="Filter by branch"
          className="h-7 w-32 pl-6 text-xs"
        />
      </div>
      <AgeFilter min={filters.ageMin} max={filters.ageMax} onChange={(ageMin, ageMax) => patch({ ageMin, ageMax })} />
      <TriStateFilter label="Drafts" value={filters.draft} onChange={(draft) => patch({ draft })} onlyLabel="Drafts only" excludeLabel="Hide drafts" />
      <TriStateFilter label="Bots" value={filters.bots} onChange={(bots) => patch({ bots })} onlyLabel="Bot PRs only" excludeLabel="Hide bot PRs" />
      {active > 0 || filters.q ? (
        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => onChange({ ...DEFAULT_FILTERS, view: filters.view })}>
          <X className="size-3" aria-hidden />
          Clear filters
        </Button>
      ) : null}
    </div>
  );
}
