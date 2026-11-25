import type { PullRequest } from "@/types/pr";

export interface Facets {
  orgs: string[];
  repos: string[];
  authors: string[];
  reviewers: string[];
  labels: string[];
}

const sorted = (values: Iterable<string>) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

/** Distinct values present in the data, used to populate filter pickers. */
export function getFacets(prs: PullRequest[]): Facets {
  return {
    orgs: sorted(prs.map((p) => p.owner)),
    repos: sorted(prs.map((p) => p.repoFullName)),
    authors: sorted(prs.map((p) => p.author.login)),
    reviewers: sorted(prs.flatMap((p) => [...p.requestedReviewers, ...p.reviewers])),
    labels: sorted(prs.flatMap((p) => p.labels.map((l) => l.name))),
  };
}
