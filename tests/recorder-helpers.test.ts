/**
 * @file tests/recorder-helpers.test.ts
 * @description Unit tests for the isolated IDE screen recorder helpers, DSP store, and recovery exports.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampVolumePercent,
  formatRecorderTime,
  saveRecordingBlob,
  startIdeRecording,
} from '../src/features/recorder/recorderEngine';
import {
  _resetRecorderStoreForTest,
  cancelCountdown,
  getRecorderSnapshot,
  subscribeRecorder,
  updateRecorderPrefs,
} from '../src/features/recorder/recorderStore';
import { RecorderCountdownHud } from '../src/features/recorder/RecorderCountdownHud';

test('clampVolumePercent clamps safely between 0% and 300%', () => {
  assert.equal(clampVolumePercent(-50), 0);
  assert.equal(clampVolumePercent(0), 0);
  assert.equal(clampVolumePercent(100), 100);
  assert.equal(clampVolumePercent(255.6), 256);
  assert.equal(clampVolumePercent(300), 300);
  assert.equal(clampVolumePercent(999), 300);
  assert.equal(clampVolumePercent(Number.NaN), 100);
});

test('formatRecorderTime formats MM:SS and H:MM:SS accurately', () => {
  assert.equal(formatRecorderTime(0), '00:00');
  assert.equal(formatRecorderTime(9), '00:09');
  assert.equal(formatRecorderTime(65), '01:05');
  assert.equal(formatRecorderTime(600), '10:00');
  assert.equal(formatRecorderTime(3661), '1:01:01');
  assert.equal(formatRecorderTime(-5), '00:00');
});

test('recorderStore updates prefs cleanly and notifies subscribers outside React tree', () => {
  _resetRecorderStoreForTest();
  let calls = 0;
  const unsub = subscribeRecorder(() => { calls++; });

  updateRecorderPrefs({ includeMic: false, noiseRemoval: false, volumePct: 450 });
  const snap = getRecorderSnapshot();
  assert.equal(snap.includeMic, false);
  assert.equal(snap.noiseRemoval, false);
  assert.equal(snap.volumePct, 300);
  assert.equal(calls, 1);

  unsub();
  _resetRecorderStoreForTest();
});

test('recorder module exports RecorderPanel, RecorderCountdownHud, and engine helpers cleanly', () => {
  const indexSrc = fs.readFileSync(path.resolve('src/features/recorder/index.ts'), 'utf8');
  assert.match(indexSrc, /export\s*\{\s*RecorderPanel\s*\}/);
  assert.match(indexSrc, /export\s*\{\s*RecorderCountdownHud\s*\}/);
  assert.ok(RecorderCountdownHud);
  assert.equal(typeof startIdeRecording, 'function');
  assert.equal(typeof saveRecordingBlob, 'function');
  assert.equal(typeof cancelCountdown, 'function');
});

test('recorderStore tracks selectedAudioDevice, fps, countdownEnabled and clears cleanly on reset', () => {
  _resetRecorderStoreForTest();
  updateRecorderPrefs({
    selectedAudioDevice: 'USB Headset Mic',
    fps: 60,
    countdownEnabled: false,
  });
  const snap = getRecorderSnapshot();
  assert.equal(snap.selectedAudioDevice, 'USB Headset Mic');
  assert.equal(snap.fps, 60);
  assert.equal(snap.countdownEnabled, false);
  assert.equal(snap.countdown, null);
  assert.equal(snap.paused, false);
  _resetRecorderStoreForTest();
  assert.equal(getRecorderSnapshot().selectedAudioDevice, '');
  assert.equal(getRecorderSnapshot().fps, 30);
  assert.equal(getRecorderSnapshot().countdownEnabled, true);
  assert.equal(getRecorderSnapshot().starting, false);
  assert.equal(getRecorderSnapshot().showGo, false);
  assert.equal(getRecorderSnapshot().micLevel, 0);
  assert.equal(getRecorderSnapshot().hasLiveMeter, false);
});

test('recorder exports pre-warming capture & audio cue helpers and removes garbling dynaudnorm', () => {
  const indexSrc = fs.readFileSync(path.resolve('src/features/recorder/index.ts'), 'utf8');
  assert.match(indexSrc, /prepareIdeRecording/);
  assert.match(indexSrc, /listWebAudioDevices/);
  assert.match(indexSrc, /playCountdownCue/);

  const engineSrc = fs.readFileSync(path.resolve('src/features/recorder/recorderEngine.ts'), 'utf8');
  assert.match(engineSrc, /echoCancellation:\s*false/);
  assert.match(engineSrc, /audioCtx\.resume\(\)/);

  const rustSrc = fs.readFileSync(path.resolve('src-tauri/src/recorder.rs'), 'utf8');
  assert.doesNotMatch(rustSrc, /dynaudnorm=/);
  assert.doesNotMatch(rustSrc, /afftdn=nr=14:nf=-30:tn=1/);
  assert.match(rustSrc, /-audio_buffer_size/);
});

