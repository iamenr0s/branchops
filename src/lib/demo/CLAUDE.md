# src/lib/demo

Demo mode data and simulated actions.

- Data generation is deterministic (seeded PRNG) so tests and screenshots are stable. Dates are relative to "now".
- Minimum dataset: 2 organisations, 5 repositories, 10 developers, 50 PRs, with mixed review states, passing/failing/pending CI, merge conflicts, Dependabot and Renovate PRs, stale PRs, drafts and PRs merged this week.
- `DemoDataSource` implements the full `PRDataSource` interface. Simulated mutations update in-memory state so the UI reflects them, and apply the same eligibility rules as live mode (e.g. can't merge with failing required checks).
- Every simulated result carries `simulated: true`; the UI shows a "Simulated" label wherever a real action would show confirmation.
