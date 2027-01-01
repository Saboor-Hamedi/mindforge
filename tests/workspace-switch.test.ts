import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areWorkspaceRootsEqual,
  getWorkspaceFolderName,
  normalizeRelWorkspacePath,
  normalizeWorkspaceRootKey,
} from '../src/utils/workspacePath.ts';
import { loadWorkspaceSessionTabs, saveWorkspaceSessionTabs } from '../src/utils/storage.ts';
import { WorkspaceSkeleton } from '../src/components/WorkspaceSkeleton.tsx';

function installMemoryStorage() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  return map;
}

test('workspace path helpers normalize slashes, trailing slashes, and casing', () => {
  assert.equal(normalizeWorkspaceRootKey('C:\\Users\\Dev\\Project\\'), 'c:/users/dev/project');
  assert.equal(normalizeWorkspaceRootKey('c:/users/dev/project///'), 'c:/users/dev/project');
  assert.equal(normalizeWorkspaceRootKey('/'), '/');
  assert.equal(normalizeWorkspaceRootKey('C:\\'), 'c:/');
  assert.equal(
    areWorkspaceRootsEqual('C:\\Code\\MyApp\\', 'c:/code/myapp'),
    true
  );
  assert.equal(areWorkspaceRootsEqual('/tmp/app-a', '/tmp/app-b'), false);
  assert.equal(normalizeRelWorkspacePath('\\src\\components\\App.tsx'), 'src/components/App.tsx');
  assert.equal(getWorkspaceFolderName('C:\\Users\\Dev\\MindForge\\'), 'MindForge');
  assert.equal(getWorkspaceFolderName('/home/dev/api-service/'), 'api-service');
  assert.equal(getWorkspaceFolderName(null), 'Workspace');
});

test('session tab persistence restores across slash and casing variants when switching projects', () => {
  installMemoryStorage();

  saveWorkspaceSessionTabs('C:\\Projects\\Alpha\\', {
    openTabPaths: ['\\src\\index.ts', 'README.md'],
    activeTabPath: '\\src\\index.ts',
    splitTabPath: 'README.md',
    cursors: { '\\src\\index.ts': 42, 'README.md': 10 },
  });

  saveWorkspaceSessionTabs('/projects/beta/', {
    openTabPaths: ['app/main.py'],
    activeTabPath: 'app/main.py',
    splitTabPath: null,
    cursors: { 'app/main.py': 7 },
  });

  const alpha = loadWorkspaceSessionTabs('c:/projects/alpha');
  assert.ok(alpha);
  assert.deepEqual(alpha.openTabPaths, ['src/index.ts', 'README.md']);
  assert.equal(alpha.activeTabPath, 'src/index.ts');
  assert.equal(alpha.splitTabPath, 'README.md');
  assert.equal(alpha.cursors['src/index.ts'], 42);

  const beta = loadWorkspaceSessionTabs('/PROJECTS/BETA');
  assert.ok(beta);
  assert.deepEqual(beta.openTabPaths, ['app/main.py']);
  assert.equal(beta.activeTabPath, 'app/main.py');
  assert.equal(beta.cursors['app/main.py'], 7);
});

test('WorkspaceSkeleton component is exported cleanly', () => {
  assert.ok(WorkspaceSkeleton);
});
