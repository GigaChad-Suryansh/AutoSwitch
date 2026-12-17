import type { Checks } from "@/lib/ci";

const CHECK_TEXT: Record<Checks["state"], string> = {
  passing: "passing",
  failing: "failing",
  pending: "running",
  none: "none set up",
  unknown: "couldn't read",
};

/**
 * Three separate answers, because one doesn't imply the next:
 * the work landed on GitHub, the tests passed, the app actually runs.
 */
export function WorkStatus({ landed, checks }: { landed: number; checks: Checks }) {
  const bad = checks.state === "failing";
  return (
    <dl aria-label="Latest work status" className="mt-4 grid gap-x-6 gap-y-1 rounded-2xl border border-line bg-surface p-4 text-sm sm:grid-cols-3">
      <div>
        <dt className="text-muted">Landed on GitHub</dt>
        <dd className="font-semibold">{landed ? `${landed} commit${landed === 1 ? "" : "s"}` : "Nothing yet"}</dd>
      </div>
      <div>
        <dt className="text-muted">Tests and checks</dt>
        <dd className={`font-semibold ${bad ? "text-danger" : ""}`}>
          {CHECK_TEXT[checks.state]}
          {bad && checks.failing.length > 0 && <span className="font-normal"> ({checks.failing.slice(0, 2).join(", ")})</span>}
        </dd>
      </div>
      <div>
        <dt className="text-muted">App runs</dt>
        <dd className="font-semibold">Not checked</dd>
      </div>
      {checks.state !== "passing" && landed > 0 && (
        <p className="text-muted sm:col-span-3">A commit landing doesn&apos;t mean the code works. The next AI is told to run the tests first.</p>
      )}
    </dl>
  );
}
