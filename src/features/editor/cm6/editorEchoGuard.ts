/**
 * @file src/features/editor/cm6/editorEchoGuard.ts
 * @description Lightweight O(1)-memory FIFO echo guards for CodeMirror <-> React sync.
 * Prevents stale parent commits from overwriting live CM6 buffers or snapping the caret
 * back during rapid typing, held Backspace, or held j/k/Arrow navigation on huge files.
 */

export interface DocEchoEntry {
  len: number;
  hash: number;
  ts: number;
}

export interface CursorEchoEntry {
  cursor: number;
  ts: number;
}

const MAX_DOC_ECHOES = 64;
const MAX_CURSOR_ECHOES = 96;
const ECHO_TTL_MS = 5000;

/**
 * Computes a fast deterministic 32-bit FNV-1a hash with length pairing.
 * Samples large documents uniformly after prefix/suffix so fingerprinting stays sub-millisecond.
 */
export function computeDocFingerprint(text: string): { len: number; hash: number } {
  const len = text.length;
  let h = 0x811c9dc5;
  const mix = (code: number) => {
    h ^= code;
    h = Math.imul(h, 0x01000193);
  };

  if (len <= 16384) {
    for (let i = 0; i < len; i++) mix(text.charCodeAt(i));
  } else {
    const edge = 2048;
    for (let i = 0; i < edge; i++) mix(text.charCodeAt(i));
    const stride = Math.max(1, Math.floor((len - edge * 2) / 4096));
    for (let i = edge; i < len - edge; i += stride) mix(text.charCodeAt(i));
    for (let i = len - edge; i < len; i++) mix(text.charCodeAt(i));
  }
  return { len, hash: h >>> 0 };
}

export function recordDocEchoEntry(
  docs: DocEchoEntry[],
  cursors: CursorEchoEntry[],
  text: string,
  cursor: number,
  now = Date.now()
): void {
  const fp = computeDocFingerprint(text);
  docs.push({ len: fp.len, hash: fp.hash, ts: now });
  if (docs.length > MAX_DOC_ECHOES) docs.splice(0, docs.length - MAX_DOC_ECHOES);
  recordCursorEchoEntry(cursors, cursor, now);
}

export function recordCursorEchoEntry(
  cursors: CursorEchoEntry[],
  cursor: number,
  now = Date.now()
): void {
  cursors.push({ cursor, ts: now });
  if (cursors.length > MAX_CURSOR_ECHOES) cursors.splice(0, cursors.length - MAX_CURSOR_ECHOES);
}

export function consumeMatchingDocEcho(
  docs: DocEchoEntry[],
  text: string,
  now = Date.now()
): boolean {
  while (docs.length > 0 && now - docs[0].ts > ECHO_TTL_MS) docs.shift();
  const fp = computeDocFingerprint(text);
  const idx = docs.findIndex((d) => d.len === fp.len && d.hash === fp.hash);
  if (idx === -1) return false;
  docs.splice(0, idx + 1);
  return true;
}

export function consumeMatchingCursorEcho(
  cursors: CursorEchoEntry[],
  cursor: number,
  now = Date.now()
): boolean {
  while (cursors.length > 0 && now - cursors[0].ts > ECHO_TTL_MS) cursors.shift();
  const idx = cursors.findIndex((c) => c.cursor === cursor);
  if (idx === -1) return false;
  cursors.splice(0, idx + 1);
  return true;
}
