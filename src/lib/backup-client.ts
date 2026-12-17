"use client";

import { buildBackup } from "./backup";
import { snapshotFileStores } from "./files";
import { download } from "./handoff";
import { markBackedUp } from "./storage-health";
import { snapshotProjects } from "./store";

/** Downloads everything that's only in this browser as one file, and remembers when. */
export function downloadBackup(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  download(`autoswitch-backup-${day}.json`, buildBackup(snapshotProjects(), snapshotFileStores(), now.getTime()), "application/json");
  markBackedUp(now.getTime());
}
