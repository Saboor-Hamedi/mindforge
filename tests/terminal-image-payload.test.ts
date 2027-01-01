import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TERMINAL_WORKSPACE_KEY,
  getSessionsForWorkspace,
  getTerminalWorkspaceKey,
} from '../src/features/terminal/terminalHelpers.tsx';
import {
  buildDeltaProjectFiles,
  isBinaryOrDataUriFile,
} from '../src/features/agent/mentorMemory.ts';
import type { TerminalSessionConfig } from '../src/types.ts';

test('terminal sessions are scoped and matched per workspace root across slash/case variants', () => {
  assert.equal(getTerminalWorkspaceKey(null), DEFAULT_TERMINAL_WORKSPACE_KEY);
  assert.equal(getTerminalWorkspaceKey(''), DEFAULT_TERMINAL_WORKSPACE_KEY);
  assert.equal(
    getTerminalWorkspaceKey('C:\\Users\\Dev\\Alpha\\'),
    getTerminalWorkspaceKey('c:/users/dev/alpha')
  );

  const keyA = getTerminalWorkspaceKey('/projects/alpha');
  const keyB = getTerminalWorkspaceKey('/projects/beta');
  const sessions: TerminalSessionConfig[] = [
    { id: 's1', name: 'bash', color: '#34D399', shell: 'bash', workspaceKey: keyA, cwd: '/projects/alpha' },
    { id: 's2', name: 'dev', color: '#60A5FA', shell: 'bash', workspaceKey: keyA, cwd: '/projects/alpha' },
    { id: 's3', name: 'bash', color: '#34D399', shell: 'bash', workspaceKey: keyB, cwd: '/projects/beta' },
    { id: 's4', name: 'legacy', color: '#FBBF24', shell: 'bash' },
  ];

  assert.deepEqual(
    getSessionsForWorkspace(sessions, keyA).map((s) => s.id),
    ['s1', 's2']
  );
  assert.deepEqual(
    getSessionsForWorkspace(sessions, keyB).map((s) => s.id),
    ['s3']
  );
  assert.deepEqual(
    getSessionsForWorkspace(sessions, DEFAULT_TERMINAL_WORKSPACE_KEY).map((s) => s.id),
    ['s4']
  );
});

test('isBinaryOrDataUriFile excludes raster images and base64 data URIs from AI payloads', () => {
  assert.equal(isBinaryOrDataUriFile('assets/icon.png', ''), true);
  assert.equal(isBinaryOrDataUriFile('public/photo.JPEG', ''), true);
  assert.equal(isBinaryOrDataUriFile('custom-blob', 'data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isBinaryOrDataUriFile('src/App.tsx', 'export const App = () => null;'), false);
  assert.equal(isBinaryOrDataUriFile('assets/logo.svg', '<svg viewBox="0 0 10 10"></svg>'), false);
});

test('buildDeltaProjectFiles omits binary/image contents and respects total payload budget', () => {
  const bigImageDataUri = `data:image/png;base64,${'A'.repeat(2_000_000)}`;
  const bigSourceA = `// a\n${'x'.repeat(30_000)}`;
  const bigSourceB = `// b\n${'y'.repeat(30_000)}`;
  const activeSource = 'export const active = true;';
  const hashes = new Map<string, string>();

  const { payloadFiles } = buildDeltaProjectFiles({
    files: [
      { path: 'assets/icon.png', language: 'plaintext', content: bigImageDataUri },
      { path: 'src/bigA.ts', language: 'typescript', content: bigSourceA },
      { path: 'src/bigB.ts', language: 'typescript', content: bigSourceB },
      { path: 'src/active.ts', language: 'typescript', content: activeSource },
    ],
    activeFilePath: 'src/active.ts',
    pinnedPaths: [],
    lastSentHashes: hashes,
    maxTotalChars: 40_000,
  });

  const icon = payloadFiles.find((f) => f.path === 'assets/icon.png');
  assert.ok(icon);
  assert.equal(icon.content, undefined);

  const active = payloadFiles.find((f) => f.path === 'src/active.ts');
  assert.ok(active);
  assert.equal(active.content, activeSource);

  const totalContentSent = payloadFiles.reduce((acc, f) => acc + (f.content?.length ?? 0), 0);
  assert.ok(totalContentSent <= 40_000, `expected <= 40000 chars, got ${totalContentSent}`);
});
