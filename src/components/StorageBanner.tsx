"use client";

import { downloadBackup } from "@/lib/backup-client";
import { useStorageProblem } from "@/lib/storage-health";

/** Shown when the browser refused to save. Until a backup is downloaded, closing the tab loses the latest changes. */
export function StorageBanner() {
  const problem = useStorageProblem();
  if (!problem) return null;
  return (
    <div role="alert" aria-label="Your browser couldn't save" className="border-b border-lane bg-lane-soft px-4 py-3 text-center text-sm">
      <span className="font-semibold">This browser couldn&apos;t save your latest changes</span> (its storage may be full or blocked). They are kept in this tab only.{" "}
      <button type="button" onClick={() => downloadBackup()} className="font-semibold text-baton underline">
        Download a backup now
      </button>
    </div>
  );
}
