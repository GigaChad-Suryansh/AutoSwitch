"use client";

import { getAgent } from "@/lib/agents";
import { formatDuration, type Brain } from "@/lib/brain";

const STAGE: Record<Brain["stage"], string> = {
  empty: "Not planned yet",
  starting: "Just starting",
  building: "Building",
  "wrapping up": "Wrapping up",
  done: "Roadmap complete",
};

/** The project brain card: where the project stands, in plain words. Worked out from the project's own data, with no AI involved. */
export function ProjectBrain({ brain }: { brain: Brain }) {
  const { progress } = brain;
  return (
    <section aria-labelledby="brain" className="mt-4 rounded-2xl bg-tile p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="brain" className="font-display text-base font-semibold">
          Project brain
        </h3>
        <p className="text-muted">
          {STAGE[brain.stage]}
          {progress.total ? `, ${progress.done} of ${progress.total} steps done` : ""}
        </p>
      </div>

      {progress.total > 0 && (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Project progress">
          <div className="h-full bg-baton" style={{ width: `${progress.percent}%` }} />
        </div>
      )}

      <p className="mt-3 font-semibold">{brain.suggestion}</p>

      {brain.attention.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5" aria-label="Needs attention">
          {brain.attention.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}

      {(brain.inProgress.length > 0 || brain.knownIssues.length > 0) && (
        <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {brain.inProgress.length > 0 && (
            <div>
              <dt className="text-muted">In progress</dt>
              <dd>{brain.inProgress.slice(0, 3).join("; ")}</dd>
            </div>
          )}
          {brain.knownIssues.length > 0 && (
            <div>
              <dt className="text-muted">Known issues</dt>
              <dd>{brain.knownIssues.slice(0, 3).join("; ")}</dd>
            </div>
          )}
        </dl>
      )}

      {brain.time.length > 0 && (
        <p className="mt-3 text-muted">
          Time by AI:{" "}
          {brain.time.map((t, i) => (
            <span key={t.agentId}>
              {i > 0 && ", "}
              <span className="text-ink">{getAgent(t.agentId).name}</span> {formatDuration(t.ms)}
            </span>
          ))}
          {brain.switches > 0 ? ` · ${brain.switches} switch${brain.switches === 1 ? "" : "es"}` : ""}
        </p>
      )}
    </section>
  );
}
