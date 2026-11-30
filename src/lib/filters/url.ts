import { DEFAULT_FILTERS, filterStateSchema, type FilterState } from "@/lib/validation/filters";

type ListKey = "orgs" | "repos" | "authors" | "reviewers" | "labels" | "review" | "ci" | "readiness";
// URL param name -> FilterState key. Lists use repeated params (values may contain commas).
const LIST_PARAMS: Array<[string, ListKey]> = [
  ["org", "orgs"], ["repo", "repos"], ["author", "authors"], ["reviewer", "reviewers"], ["label", "labels"],
  ["review", "review"], ["ci", "ci"], ["readiness", "readiness"],
];

/** Lenient parse: invalid params fall back to defaults instead of breaking the page. */
export function parseFilterParams(params: URLSearchParams): FilterState {
  const raw: Record<string, unknown> = {};
  for (const key of ["view", "q", "branch", "draft", "bots"] as const) {
    const v = params.get(key);
    if (v !== null) raw[key] = v;
  }
  for (const key of ["ageMin", "ageMax"] as const) {
    const v = params.get(key);
    if (v !== null && v !== "" && Number.isFinite(Number(v))) raw[key] = Number(v);
  }
  for (const [param, key] of LIST_PARAMS) {
    const values = params.getAll(param);
    if (values.length > 0) raw[key] = values;
  }
  const result: FilterState = { ...DEFAULT_FILTERS };
  for (const [key, value] of Object.entries(raw)) {
    const field = filterStateSchema.shape[key as keyof FilterState].safeParse(value);
    if (field.success) (result as Record<string, unknown>)[key] = field.data;
  }
  return result;
}

/** Serialises only non-default values so URLs stay short and shareable. */
export function toSearchParams(f: FilterState): URLSearchParams {
  const p = new URLSearchParams();
  if (f.view !== "all") p.set("view", f.view);
  if (f.q) p.set("q", f.q);
  if (f.branch) p.set("branch", f.branch);
  if (f.draft !== "any") p.set("draft", f.draft);
  if (f.bots !== "any") p.set("bots", f.bots);
  if (f.ageMin !== undefined) p.set("ageMin", String(f.ageMin));
  if (f.ageMax !== undefined) p.set("ageMax", String(f.ageMax));
  for (const [param, key] of LIST_PARAMS) for (const v of f[key]) p.append(param, v);
  return p;
}

/** True when two filter states select the same pull requests (compared in canonical URL form). */
export function sameFilters(a: FilterState, b: FilterState): boolean {
  return toSearchParams(a).toString() === toSearchParams(b).toString();
}
