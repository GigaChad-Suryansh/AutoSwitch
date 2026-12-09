"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AGENTS, getAgent } from "@/lib/agents";
import { formatDuration } from "@/lib/brain";
import { savedChat } from "@/lib/chats";
import { shownSessions } from "@/lib/sessions";
import { growTree, hitLimb, limbs as makeLimbs, MAX_DEPTH, type Limb, type Seg } from "@/lib/tree";
import type { Session } from "@/lib/types";

type Colors = { muted: string; line: string; lane: string; surface: string; ink: string };

function readColors(): Colors {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string, fallback: string) => css.getPropertyValue(n).trim() || fallback;
  return { muted: v("--muted", "#6a6a6f"), line: v("--line", "#e3e3e8"), lane: v("--lane", "#f2a900"), surface: v("--surface", "#fff"), ink: v("--ink", "#1d1d1f") };
}

/**
 * The project as a fractal tree: the trunk is the project and each AI is a limb that keeps splitting, deeper the more
 * that AI has done. AIs not used yet are short faint sprigs. It grows when the page opens, bends toward your pointer,
 * and a click on a limb (or its name below the tree) shows what that AI did. The lines are worked out in lib/tree.ts.
 */
export function ProjectTree({ name, sessions }: { name: string; sessions: Session[] }) {
  const all = useMemo(() => makeLimbs(sessions, Date.now()), [sessions]);
  const shown = shownSessions(sessions);
  const live = all.find((l) => l.live);
  const [picked, setPicked] = useState<string>();
  const selectedId = picked ?? live?.agentId ?? shown.at(-1)?.agentId;
  const selected = all.find((l) => l.agentId === selectedId);
  const usedNames = all.filter((l) => l.used).map((l) => getAgent(l.agentId).name);

  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // What the animation loop reads. It lives in refs so a click never restarts the loop.
  const live$ = useRef({ limbs: all, selected: selectedId, hover: undefined as string | undefined, start: 0 });
  live$.current.limbs = all;
  live$.current.selected = selectedId;
  const redraw = useRef<() => void>(() => {});
  const [replays, setReplays] = useState(0);

  useEffect(() => {
    const cv = canvas.current;
    const wrap = box.current;
    const c2d = cv?.getContext("2d");
    if (!cv || !wrap || !c2d) return;
    const ctx: CanvasRenderingContext2D = c2d;
    const state = live$.current;
    state.start = performance.now();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0;
    let h = 0;
    let raf = 0;
    let visible = true;
    let segs: Seg[] = [];
    let colors = readColors();
    const mouse = { x: 0, y: 0, tx: 0, ty: 0, strength: 0, target: 0 };
    const byId = (id: string | null) => state.limbs.find((l) => l.agentId === id);

    const resize = () => {
      w = Math.max(240, wrap.clientWidth);
      h = Math.round(Math.min(480, Math.max(320, w * 0.72)));
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    function draw() {
      const now = performance.now();
      const t = reduced ? 1e3 : (now - state.start) / 1000;
      mouse.x += (mouse.tx - mouse.x) * 0.15;
      mouse.y += (mouse.ty - mouse.y) * 0.15;
      mouse.strength += (mouse.target - mouse.strength) * 0.08;
      colors = readColors();
      segs = growTree({ w, h, limbs: state.limbs, t, mouse: reduced ? undefined : { x: mouse.x, y: mouse.y, strength: mouse.strength } });

      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = "round";
      const pulse = 0.5 + 0.5 * Math.sin(now / 350);
      const k = Math.min(1, Math.max(0.55, Math.min(h, w / 1.35) / 420)); // smaller blooms on small screens
      for (const s of segs) {
        const limb = byId(s.agentId);
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        if (!limb) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = colors.muted;
          ctx.lineWidth = 6;
          ctx.stroke();
          continue;
        }
        const on = limb.agentId === state.selected || limb.agentId === state.hover;
        const color = limb.used ? getAgent(limb.agentId).color : colors.line;
        ctx.strokeStyle = color;
        ctx.globalAlpha = limb.used ? 1 - (s.depth / (MAX_DEPTH + 1)) * 0.65 : 0.9;
        ctx.lineWidth = (limb.used ? Math.max(0.9, 3 + limb.extra - s.depth * 0.38) : 1.4) + (on ? 1.2 : 0);
        ctx.shadowColor = on && limb.used ? color : "transparent";
        ctx.shadowBlur = on && limb.used ? 8 : 0;
        ctx.stroke();
      }
      ctx.shadowBlur = 0;

      // blooms at the end of every limb
      for (const s of segs) {
        if (!s.tip) continue;
        const limb = byId(s.agentId);
        if (!limb) continue;
        const color = limb.used ? getAgent(limb.agentId).color : colors.line;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(s.x2, s.y2, (limb.live ? 4 + pulse * 1.6 : limb.used ? 3.2 : 2.6) * k, 0, Math.PI * 2);
        ctx.fillStyle = limb.live ? colors.lane : colors.surface;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = color;
        ctx.stroke();
        if (limb.live) {
          ctx.shadowColor = colors.lane;
          ctx.shadowBlur = 10 * pulse;
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
      ctx.globalAlpha = 1;

      // the name of the limb under the pointer
      if (state.hover) {
        const l = byId(state.hover)!;
        const text = `${getAgent(l.agentId).name}${l.used ? ` · ${l.sessions} session${l.sessions === 1 ? "" : "s"}` : " · not used yet"}`;
        ctx.font = "600 13px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
        const tw = ctx.measureText(text).width + 20;
        const x = Math.min(Math.max(8, mouse.tx + 14), w - tw - 8);
        const y = Math.min(Math.max(8, mouse.ty - 38), h - 32);
        ctx.fillStyle = colors.ink;
        ctx.beginPath();
        ctx.roundRect(x, y, tw, 26, 13);
        ctx.fill();
        ctx.fillStyle = colors.surface;
        ctx.textBaseline = "middle";
        ctx.fillText(text, x + 10, y + 13.5);
      }
    }

    const loop = () => {
      draw();
      raf = 0;
      if (visible && !reduced) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (reduced) draw();
      else if (!raf && visible) raf = requestAnimationFrame(loop);
    };
    redraw.current = kick;

    const local = (e: PointerEvent | MouseEvent) => {
      const r = cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      mouse.tx = p.x;
      mouse.ty = p.y;
      if (mouse.target === 0) {
        mouse.x = p.x;
        mouse.y = p.y;
      }
      mouse.target = e.pointerType === "mouse" ? 1 : 0;
      state.hover = hitLimb(segs, p.x, p.y, e.pointerType === "mouse" ? 10 : 16);
      cv.style.cursor = state.hover ? "pointer" : "default";
      kick();
    };
    const onLeave = () => {
      mouse.target = 0;
      state.hover = undefined;
      kick();
    };
    const onClick = (e: MouseEvent) => {
      const p = local(e);
      const id = hitLimb(segs, p.x, p.y, 16);
      if (id) setPicked(id);
    };
    cv.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerleave", onLeave);
    cv.addEventListener("click", onClick);

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting;
      if (visible) kick();
    });
    io.observe(cv);
    const theme = new MutationObserver(kick);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    resize();
    if (!reduced) raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      theme.disconnect();
      cv.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerleave", onLeave);
      cv.removeEventListener("click", onClick);
    };
  }, [replays]);

  // A pick made with the names below the tree needs a redraw to show the highlight when motion is reduced.
  useEffect(() => redraw.current(), [selectedId]);

  return (
    <section aria-labelledby="tree" className="card mt-8 overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="tree" className="font-display text-2xl font-semibold">
          Your project tree
        </h2>
        <button type="button" onClick={() => setReplays((r) => r + 1)} className="text-sm font-semibold text-baton hover:underline">
          Replay growth
        </button>
      </div>
      <p className="mt-1 text-sm text-muted">
        {usedNames.length ? `${usedNames.join(", ")} ${usedNames.length === 1 ? "has" : "have"} grown a limb. ` : "Limbs grow as AIs take over. "}
        Move over the tree and click a limb.
      </p>

      <div ref={box} className="mt-3">
        <canvas ref={canvas} role="img" aria-label={`Fractal tree of the AIs that worked on ${name}: ${usedNames.join(", ") || "none yet"}`} className="block w-full touch-pan-y" />
      </div>

      <ul className="mt-2 flex flex-wrap justify-center gap-2" aria-label="AIs on the tree">
        {AGENTS.map((a) => {
          const l = all.find((x) => x.agentId === a.id)!;
          const on = selectedId === a.id;
          return (
            <li key={a.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(a.id)}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${on ? "border-ink bg-tile font-semibold" : "border-line bg-surface"} ${l.used ? "" : "text-muted"}`}
              >
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={l.used ? { background: a.color } : { border: `2px solid ${a.color}` }} />
                {a.name}
                <span className="sr-only">{l.used ? `, ${l.sessions} session${l.sessions === 1 ? "" : "s"}` : ", not used yet"}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div aria-live="polite" className="mt-4 min-h-24 rounded-2xl bg-tile p-4 text-sm">
        {selected ? <Detail sessions={sessions} limb={selected} /> : <p className="text-muted">Pick an AI above to see what it did on this project.</p>}
      </div>
    </section>
  );
}

function Detail({ sessions, limb }: { sessions: Session[]; limb: Limb }) {
  const agent = getAgent(limb.agentId);
  if (!limb.used) {
    return (
      <>
        <p className="font-semibold">{agent.name} hasn&apos;t worked on this project yet.</p>
        <p className="mt-1 text-muted">Its limb grows when you switch to it.</p>
        <button
          type="button"
          onClick={() => {
            const b = document.querySelector<HTMLElement>(`[data-agent="${agent.id}"]`);
            b?.scrollIntoView({ block: "center", behavior: "smooth" });
            b?.focus();
          }}
          className="mt-2 font-semibold text-baton hover:underline"
        >
          Go to {agent.name} below
        </button>
      </>
    );
  }
  const mine = shownSessions(sessions).filter((s) => s.agentId === agent.id);
  const chat = savedChat(sessions, agent);
  return (
    <>
      <p className="font-semibold">
        {agent.name}
        <span className="font-normal text-muted">
          {" "}
          · {limb.sessions} session{limb.sessions === 1 ? "" : "s"} · {formatDuration(limb.ms)}
          {limb.live ? " · working now" : ""}
        </span>
      </p>
      <ul className="mt-2 space-y-1 text-muted">
        {[...mine].reverse().map((s) => (
          <li key={s.id}>
            {new Date(s.startedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}, {formatDuration((s.endedAt ?? Date.now()) - s.startedAt)}
            {s.endedAt ? (s.endReason ? `, ${s.endReason.toLowerCase()}` : "") : ", running"}
          </li>
        ))}
      </ul>
      {chat && (
        <a href={chat} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-baton hover:underline">
          Open this chat
        </a>
      )}
    </>
  );
}
