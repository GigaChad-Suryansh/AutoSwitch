"use client";

import { toast } from "./Toaster";

export async function copy(text: string, msg = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
    return true;
  } catch {
    toast("Couldn't copy — select the text and copy it yourself");
    return false;
  }
}

/** Copies the prompt, then opens the AI's own website in a new tab. */
export async function copyAndOpen(text: string, url: string, name: string) {
  // Open first so popup blockers see it as part of the click.
  window.open(url, "_blank", "noopener,noreferrer");
  await copy(text, `Prompt copied — paste it into ${name}`);
}

export function PromptBox({ text, label }: { text: string; label: string }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-sm font-medium text-muted">{label}</span>
        <button type="button" onClick={() => copy(text)} className="text-sm font-semibold text-baton hover:underline">
          Copy
        </button>
      </div>
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-paper p-3 text-xs leading-relaxed">
        {text}
      </pre>
    </div>
  );
}
