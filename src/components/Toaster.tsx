"use client";

import { useEffect, useState } from "react";

type Toast = { id: number; text: string };
let push: ((text: string) => void) | null = null;

export function toast(text: string) {
  push?.(text);
}

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    push = (text) => {
      const id = Date.now() + Math.random();
      setItems((t) => [...t, { id, text }]);
      setTimeout(() => setItems((t) => t.filter((x) => x.id !== id)), 3200);
    };
    return () => {
      push = null;
    };
  }, []);
  return (
    <div aria-live="polite" className="fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
      {items.map((t) => (
        <div key={t.id} className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-lg">
          {t.text}
        </div>
      ))}
    </div>
  );
}
