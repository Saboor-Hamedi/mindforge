import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_TERMINAL_WORKSPACE_PREFS,
  loadTerminalOpenForWorkspace,
  loadTerminalOpenMap,
  pruneWorkspaceRecord,
  removeTerminalOpenForWorkspace,
  saveTerminalOpenForWorkspace,
} from '../src/features/terminal/terminalHelpers.tsx';
import {
  loadWorkspaceSessionTabs,
  recordRecentProject,
  removeRecentProject,
  saveWorkspace,
  saveWorkspaceSessionTabs,
} from '../src/utils/storage.ts';
import { getAppConfig, MAX_CONFIG_KEY_BYTES } from '../src/utils/appConfigStore.ts';
import { appendFileSnapshot, pruneFileHistory, type FileSnapshot } from '../src/utils/fileHistory.ts';
import {
  clearSuggestionCheckpoints,
  recordSuggestionCheckpoint,
} from '../src/features/agent/suggestionCheckpointStore.ts';
import type { WorkspaceNode } from '../src/types.ts';

test('per-workspace terminal open state is isolated, normalized, removable, and bounded', () => {
  const alpha = 'C:\\Work\\Alpha\\';
  const alphaAlt = 'c:/work/alpha';
  const beta = '/work/beta';

  saveTerminalOpenForWorkspace(alpha, true);
  saveTerminalOpenForWorkspace(beta, false);
  assert.equal(loadTerminalOpenForWorkspace(alphaAlt), true);
  assert.equal(loadTerminalOpenForWorkspace(beta), false);
  assert.equal(loadTerminalOpenForWorkspace('/work/never-opened'), false);

  removeTerminalOpenForWorkspace(alphaAlt);
  assert.equal(loadTerminalOpenForWorkspace(alpha), false);

  for (let i = 0; i < MAX_TERMINAL_WORKSPACE_PREFS + 5; i++) {
    saveTerminalOpenForWorkspace(`/work/proj_${i}`, i % 2 === 0);
  }
  const map = loadTerminalOpenMap();
  assert.ok(Object.keys(map).length <= MAX_TERMINAL_WORKSPACE_PREFS);
  assert.equal(pruneWorkspaceRecord({ a: 1, b: 2, c: 3 }, 2).a, undefined);
  assert.deepEqual(pruneWorkspaceRecord({ a: 1, b: 2, c: 3 }, 2), { b: 2, c: 3 });
});

test('removeRecentProject deletes orphaned session tab metadata without touching other projects', () => {
  const alpha = '/projects/alpha-clean';
  const beta = '/projects/beta-keep';

  recordRecentProject(alpha);
  recordRecentProject(beta);
  saveWorkspaceSessionTabs(alpha, {
    openTabPaths: ['src/index.ts'],
    activeTabPath: 'src/index.ts',
    splitTabPath: null,
    cursors: { 'src/index.ts': 42 },
  });
  saveWorkspaceSessionTabs(beta, {
    openTabPaths: ['main.py'],
    activeTabPath: 'main.py',
    splitTabPath: null,
    cursors: { 'main.py': 10 },
  });

  removeRecentProject(alpha);
  assert.equal(loadWorkspaceSessionTabs(alpha), null);
  assert.deepEqual(loadWorkspaceSessionTabs(beta)?.openTabPaths, ['main.py']);
});

test('saveWorkspace never duplicates project source files into app_config.json', () => {
  const nodes: WorkspaceNode[] = [
    {
      id: 'file_secret_src',
      parentId: null,
      name: 'huge.ts',
      kind: 'file',
      language: 'typescript',
      content: 'export const secret = "DO_NOT_STORE_IN_APPDATA";',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    },
  ];
  saveWorkspace(nodes);
  assert.equal(getAppConfig('mindforge_ide_workspace_v3', null), null);
  assert.equal(getAppConfig('file_secret_src', null), null);
});

test('fileHistory skips binary/data URIs and oversized snapshots and bounds tracked files', () => {
  let history: Record<string, FileSnapshot[]> = {};
  history = appendFileSnapshot(history, 'img_1', 'data:image/png;base64,iVBORw0KGgo=', 'Image');
  history = appendFileSnapshot(history, 'bin_1', 'abc\0def', 'Binary');
  history = appendFileSnapshot(history, 'huge_1', 'x'.repeat(130_000), 'Huge');
  assert.equal(Object.keys(history).length, 0);

  for (let i = 0; i < 45; i++) {
    history[`file_${i}`] = [
      {
        id: `snap_${i}`,
        fileId: `file_${i}`,
        timestamp: 1000 + i,
        label: 'Edit',
        content: `line ${i}`,
        added: 1,
        removed: 0,
      },
    ];
  }
  const pruned = pruneFileHistory(history);
  assert.equal(Object.keys(pruned).length, 40);
  assert.equal(pruned.file_0, undefined);
  assert.ok(pruned.file_44);
});

test('suggestionCheckpointStore keeps persisted payload strictly under appConfigStore 64KB cap', () => {
  clearSuggestionCheckpoints();
  const body = 'a'.repeat(10_000);
  for (let i = 0; i < 10; i++) {
    recordSuggestionCheckpoint({
      key: `cp_${i}`,
      fileId: `f_${i}`,
      filePath: `src/f_${i}.ts`,
      title: `Patch ${i}`,
      prevContent: body,
      nextContent: body,
      appliedAt: Date.now() + i,
    });
  }
  const persisted = getAppConfig<unknown[]>('mindforge_agent_checkpoints_v1', []);
  assert.ok(Array.isArray(persisted));
  assert.ok(persisted.length > 0, 'most recent checkpoints must persist instead of being dropped');
  assert.ok(JSON.stringify(persisted).length < MAX_CONFIG_KEY_BYTES);
  clearSuggestionCheckpoints();
});
