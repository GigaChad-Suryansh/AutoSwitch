"use client";

import { useSyncExternalStore } from "react";

// What lives only in this browser (projects, My Files, Archives) can be lost two ways:
// the browser refuses a save (storage full or blocked), or it clears the site's data later.
// This makes the first one visible, asks the browser not to do the second, and remembers the last backup.

const BACKUP_KEY = "autoswitch.lastBackup.v1";
const listeners = new Set<() => void>();
let failed = false;
let lastBackup: number | null | undefined;

const notify = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/** Called when the browser refused to save. The data is only in memory in this tab until it's backed up. */
export function reportStorageFailure() {
  if (failed) return;
  failed = true;
  notify();
}

/** Called after a save worked again. */
export function reportStorageOk() {
  if (!failed) return;
  failed = false;
  notify();
}

export const useStorageProblem = () =>
  useSyncExternalStore(
    subscribe,
    () => failed,
    () => false,
  );

/** Asks the browser to keep this site's data even when space runs low. It may say no; nothing else depends on it. */
export function requestPersistence() {
  try {
    void navigator.storage?.persist?.();
  } catch {}
}

function readBackup(): number | null {
  if (lastBackup !== undefined) return lastBackup;
  try {
    const n = Number(localStorage.getItem(BACKUP_KEY));
    lastBackup = Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    lastBackup = null;
  }
  return lastBackup;
}

export function markBackedUp(now = Date.now()) {
  lastBackup = now;
  try {
    localStorage.setItem(BACKUP_KEY, String(now));
  } catch {}
  notify();
}

export const useLastBackup = () =>
  useSyncExternalStore(
    subscribe,
    readBackup,
    () => null,
  );
