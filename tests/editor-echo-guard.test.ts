import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDocFingerprint,
  consumeMatchingCursorEcho,
  consumeMatchingDocEcho,
  CursorEchoEntry,
  DocEchoEntry,
  recordCursorEchoEntry,
  recordDocEchoEntry,
} from '../src/features/editor/cm6/editorEchoGuard.ts';

test('editorEchoGuard consumes matching doc and cursor echoes in FIFO order', () => {
  const docs: DocEchoEntry[] = [];
  const cursors: CursorEchoEntry[] = [];

  recordDocEchoEntry(docs, cursors, 'hello world', 11, 1000);
  recordDocEchoEntry(docs, cursors, 'hello worl', 10, 1030);
  recordDocEchoEntry(docs, cursors, 'hello wor', 9, 1060);

  // Stale commit matching the 2nd edit consumes entries 1 and 2, leaving 3
  assert.equal(consumeMatchingDocEcho(docs, 'hello worl', 1100), true);
  assert.equal(docs.length, 1);

  // Unrelated external content does not match
  assert.equal(consumeMatchingDocEcho(docs, 'external edit!', 1110), false);
  assert.equal(docs.length, 1);

  // Matching latest echo consumes it
  assert.equal(consumeMatchingDocEcho(docs, 'hello wor', 1120), true);
  assert.equal(docs.length, 0);

  // Cursor echoes match and drop older entries
  assert.equal(consumeMatchingCursorEcho(cursors, 10, 1120), true);
  assert.equal(cursors.length, 1);
  assert.equal(consumeMatchingCursorEcho(cursors, 9, 1130), true);
  assert.equal(cursors.length, 0);
});

test('editorEchoGuard expires stale entries after TTL and distinguishes large docs', () => {
  const docs: DocEchoEntry[] = [];
  const cursors: CursorEchoEntry[] = [];

  const bigA = 'a'.repeat(20000) + 'X' + 'b'.repeat(20000);
  const bigB = 'a'.repeat(20000) + 'Y' + 'b'.repeat(20000);
  const fpA = computeDocFingerprint(bigA);
  const fpB = computeDocFingerprint(bigB);
  assert.notEqual(fpA.hash, fpB.hash);

  recordDocEchoEntry(docs, cursors, bigA, 500, 1000);
  recordCursorEchoEntry(cursors, 501, 1000);

  // Expired after 5000ms TTL
  assert.equal(consumeMatchingDocEcho(docs, bigA, 6500), false);
  assert.equal(docs.length, 0);
  assert.equal(consumeMatchingCursorEcho(cursors, 501, 6500), false);
  assert.equal(cursors.length, 0);
});
