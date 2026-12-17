// A commit landing on GitHub says nothing about whether the code works. Three separate questions:
//   1. Did the work land?      (commits: the rest of autoswitch)
//   2. Do the tests/CI pass?   (this file, from GitHub check runs and commit statuses)
//   3. Does the app run?       (not checked: autoswitch can't see your running app)

export type Checks = {
  /** "none": no checks are set up for this repo. "unknown": GitHub wouldn't say. */
  state: "passing" | "failing" | "pending" | "none" | "unknown";
  /** Names of failing checks, at most 5. */
  failing: string[];
  total: number;
  /** The commit these were read for. */
  sha?: string;
};

export type CheckRuns = { total_count?: number; check_runs?: { name: string; status: string; conclusion: string | null }[] };
export type CombinedStatus = { state?: string; total_count?: number; statuses?: { context: string; state: string }[] };

const BAD_RUN = new Set(["failure", "timed_out", "action_required", "startup_failure"]);
const GOOD_RUN = new Set(["success", "neutral", "skipped"]);

/** Merges GitHub Actions-style check runs and older commit statuses into one answer. */
export function summarizeChecks(runs: CheckRuns | null, status: CombinedStatus | null, sha?: string): Checks {
  if (!runs && !status) return { state: "unknown", failing: [], total: 0, sha };
  const failing: string[] = [];
  let pending = false;
  let good = false;
  let total = 0;

  for (const r of runs?.check_runs ?? []) {
    total++;
    if (r.status !== "completed") pending = true;
    else if (r.conclusion && BAD_RUN.has(r.conclusion)) failing.push(r.name);
    else if (r.conclusion && GOOD_RUN.has(r.conclusion)) good = true;
    // "cancelled" and "stale" are neither a pass nor a failure: they don't count as passing.
  }
  for (const s of status?.statuses ?? []) {
    total++;
    if (s.state === "failure" || s.state === "error") failing.push(s.context);
    else if (s.state === "pending") pending = true;
    else if (s.state === "success") good = true;
  }

  const state = failing.length ? "failing" : pending ? "pending" : good ? "passing" : total ? "unknown" : "none";
  return { state, failing: [...new Set(failing)].slice(0, 5), total, sha };
}

/** What the notes claim about the code working. Matched loosely; only used to compare against the checks. */
// Not a claim when it's a goal ("make the tests pass") or a condition ("once CI is green").
const NOT_A_GOAL = String.raw`(?<!\b(?:make|making|get|getting|keep|should|must|need|needs|needs\s+to|to|until|once|when|if|before|so|ensure|ensuring|until)\s+(?:all\s+)?(?:the\s+)?(?:unit\s+|e2e\s+)?)`;
export const TESTS_CLAIM = new RegExp(
  String.raw`\b${NOT_A_GOAL}(?:all\s+)?(?:the\s+)?(?:unit\s+|e2e\s+)?(?:tests?|ci|build|checks?)\s+(?:are\s+|is\s+)?(?:now\s+|all\s+)?(?:passing|pass(?:es)?|green|succe(?:ed|eds|ssful))\b`,
  "i",
);
export const WORKS_CLAIM = /\b(everything|it|the app|the site)\s+(is\s+)?(now\s+)?(works|working|deployed|live)\b|\bfully\s+(working|functional)\b|\bproduction[- ]ready\b|\bno\s+known\s+(bugs|issues)\b/i;

const list = (names: string[]) => names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");

/** Plain-language problems between what HANDOFF.md claims and what GitHub's checks say. */
export function checkClaims(handoff: string, checks?: Checks): string[] {
  if (!checks) return [];
  const claimsTests = TESTS_CLAIM.test(handoff);
  const claimsWorks = WORKS_CLAIM.test(handoff);

  if (checks.state === "failing") {
    const which = checks.failing.length ? ` (${list(checks.failing)})` : "";
    if (claimsTests || claimsWorks) {
      return [`HANDOFF.md says the work passes or runs, but checks are failing on the latest commit${which}. The code was committed, not proven.`];
    }
    return [`Checks are failing on the latest commit${which}. Landing on GitHub doesn't mean the code works.`];
  }
  if (claimsTests && (checks.state === "none" || checks.state === "unknown")) {
    return ["HANDOFF.md says tests pass, but GitHub shows no test results for the latest commit. The next AI should run them itself."];
  }
  if (claimsTests && checks.state === "pending") {
    return ["HANDOFF.md says tests pass, but checks are still running on the latest commit."];
  }
  return [];
}
