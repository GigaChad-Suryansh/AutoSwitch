"use client";

import { AGENTS } from "@/lib/agents";

export function AgentDot({ color, size = 10 }: { color: string; size?: number }) {
  return <span aria-hidden className="inline-block shrink-0 rounded-full" style={{ background: color, width: size, height: size }} />;
}

export function AgentPicker({
  value,
  onChange,
  exclude,
}: {
  value: string;
  onChange: (id: string) => void;
  exclude?: string;
}) {
  return (
    <div role="radiogroup" aria-label="Choose an AI" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {AGENTS.filter((a) => a.id !== exclude).map((a) => {
        const on = a.id === value;
        return (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(a.id)}
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left transition-colors ${
              on ? "border-baton bg-surface ring-2 ring-baton" : "border-line bg-surface hover:border-muted"
            }`}
          >
            <AgentDot color={a.color} />
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">{a.name}</span>
              <span className="block text-xs text-muted">{a.maker}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
