"use client";

import { getAgent } from "@/lib/agents";
import { shownSessions } from "@/lib/sessions";
import type { Session } from "@/lib/types";

function duration(s: Session) {
  const ms = (s.endedAt ?? Date.now()) - s.startedAt;
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d`;
}

/**
 * The relay track: every AI that has held the project, in order,
 * with the baton (yellow) on the one running now.
 */
export function RelayTrack({ sessions: all }: { sessions: Session[] }) {
  const sessions = shownSessions(all);
  if (!sessions.length) return null;
  return (
    <ol className="flex items-stretch gap-0 overflow-x-auto pb-2" aria-label="AIs that have worked on this project">
      {sessions.map((s, i) => {
        const a = getAgent(s.agentId);
        const live = !s.endedAt;
        return (
          <li key={s.id} className="flex shrink-0 items-center">
            {i > 0 && (
              <span aria-hidden className="mx-1 h-0.5 w-6 bg-line sm:w-10" />
            )}
            <div
              className={`min-w-36 rounded-2xl border px-4 py-3 ${
                live ? "baton-live border-lane bg-lane-soft" : "border-line bg-surface"
              }`}
            >
              <div className="flex items-center gap-2">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />
                <span className="font-display text-lg font-semibold">{a.name}</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {live ? `Running for ${duration(s)}` : `${duration(s)}${s.endReason ? `, ${s.endReason.toLowerCase()}` : ""}`}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
