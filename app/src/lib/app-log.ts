import { invoke } from '@tauri-apps/api/core';

let appendQueue: Promise<void> = Promise.resolve();

/**
 * #824 — Append a diagnostic local event line to the unified daily log
 * (`solomd(<short_uuid>)_YYYY-MM-DD.log`). Serialized via a single promise queue
 * so multi-line timelines preserve chronological order without contending on
 * concurrent IPC threads, and safe in non-Tauri browser/unit-test environments.
 */
export function appendLocalLog(message: string, category = 'local'): void {
  const clean = message.trim();
  if (!clean) return;
  appendQueue = appendQueue
    .then(async () => {
      try {
        await invoke('append_app_log', { category, message: clean });
      } catch {
        // non-Tauri host or unavailable log dir
      }
    })
    .catch(() => {});
}

/**
 * #981 — Append multiple diagnostic log lines sequentially in strict order.
 */
export function appendLocalLogLines(messages: readonly string[], category = 'local'): void {
  const cleaned = messages.map((m) => m.trim()).filter(Boolean);
  if (cleaned.length === 0) return;
  appendQueue = appendQueue
    .then(async () => {
      for (const line of cleaned) {
        try {
          await invoke('append_app_log', { category, message: line });
        } catch {
          // Stop early on non-Tauri hosts so we do not loop futilely.
          break;
        }
      }
    })
    .catch(() => {});
}
