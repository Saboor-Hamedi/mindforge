/**
 * @file tests/polish-regressions.test.ts
 * @description Focused regression tests covering our Git commit graph parsers,
 * cross-platform keybindings normalization, and init.lua keybinding overrides.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCommitGraph,
  parseAheadBehind,
  parseDiskGitLog,
  parseGitNumstat,
  parseGitStatusPorcelain,
} from '../src/features/git/gitCommitGraph.ts';
import {
  DEFAULT_KEYBINDINGS,
  formatKeyComboDisplay,
  normalizeKeyCombo,
} from '../src/features/settings/utils/settingsKeybindings.ts';
import { evaluateLuaConfig } from '../src/utils/luaEngine.ts';

describe('Git commit graph & parsers', () => {
  it('parses disk git log entries including merge parents and refs', () => {
    const raw = [
      'aaa111\x1faaa1\x1fbbb222 ccc333\x1fHEAD -> lumina-languages, origin/lumina-languages\x1fAlice\x1f2026-12-30T10:00:00Z\x1fMerge master',
      'bbb222\x1fbbb2\x1f\x1fmaster\x1fBob\x1f2026-12-29T10:00:00Z\x1fInitial commit',
    ].join('\n');
    const commits = parseDiskGitLog(raw);
    assert.equal(commits.length, 2);
    assert.deepEqual(commits[0].parents, ['bbb222', 'ccc333']);
    assert.deepEqual(commits[0].refs, ['HEAD -> lumina-languages', 'origin/lumina-languages']);
    assert.equal(commits[1].parents.length, 0);

    const graph = computeCommitGraph(
      commits.map((c) => ({ id: c.hash, parents: c.parents, isMerge: c.parents.length > 1 }))
    );
    assert.equal(graph.length, 2);
    assert.ok(graph[0].lanesCount >= 1);
  });

  it('parses numstat, ahead/behind, and porcelain -z status safely', () => {
    const stats = parseGitNumstat('12\t3\tsrc/app.ts\n-\t-\tassets/icon.png\n');
    assert.equal(stats.length, 2);
    assert.equal(stats[0].additions, 12);
    assert.equal(stats[0].deletions, 3);
    assert.equal(stats[1].binary, true);

    assert.deepEqual(parseAheadBehind('3\t1\n'), { ahead: 3, behind: 1 });
    assert.equal(parseAheadBehind(''), null);

    const status = parseGitStatusPorcelain('M  src/a.ts\0?? src/new.ts\0UU src/conflict.ts\0');
    assert.equal(status.length, 3);
    assert.equal(status[0].staged, true);
    assert.equal(status[1].status, 'A');
    assert.equal(status[2].status, 'U');
  });
});

describe('Cross-platform keybindings & init.lua overrides', () => {
  it('has 75 unique, conflict-free default keybindings', () => {
    assert.equal(DEFAULT_KEYBINDINGS.length, 75);
    const seen = new Map<string, string>();
    for (const kb of DEFAULT_KEYBINDINGS) {
      const norm = normalizeKeyCombo(kb.keys);
      assert.ok(norm, `Expected valid combo for ${kb.id}`);
      assert.equal(seen.has(norm), false, `Duplicate key ${norm} between ${seen.get(norm)} and ${kb.id}`);
      seen.set(norm, kb.id);
    }
  });

  it('normalizes Vim notation and platform aliases identically', () => {
    assert.equal(normalizeKeyCombo('<C-s>'), 'ctrl+s');
    assert.equal(normalizeKeyCombo('<D-S-p>'), 'ctrl+shift+p');
    assert.equal(normalizeKeyCombo('cmd+shift+p'), 'ctrl+shift+p');
    assert.equal(normalizeKeyCombo('<M-z>'), 'alt+z');
    assert.equal(normalizeKeyCombo('option+t'), 'alt+t');
    assert.equal(formatKeyComboDisplay('ctrl+shift+p', { platform: 'mac' }), 'Cmd+Shift+P');
    assert.equal(formatKeyComboDisplay('ctrl+shift+p', { platform: 'other' }), 'Ctrl+Shift+P');
  });

  it('parses mindforge.keymap and multiline mindforge.keybindings from init.lua', () => {
    const lua = [
      'mindforge.keymap("saveFile", "<C-s>")',
      'mindforge.keybindings({',
      '  toggleWordWrap = "alt+z",',
      '  quickOpen = "cmd+p",',
      '})',
    ].join('\n');
    const res = evaluateLuaConfig(lua);
    assert.equal(res.diagnostics.length, 0);
    assert.equal(res.keybindingOverrides?.saveFile, 'ctrl+s');
    assert.equal(res.keybindingOverrides?.toggleWordWrap, 'alt+z');
    assert.equal(res.keybindingOverrides?.quickOpen, 'ctrl+p');
  });
});
