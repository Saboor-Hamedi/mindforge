/**
 * @file src/features/explorer/explorerPolish.ts
 * @description Pure Explorer helpers for `.gitignore` dimming and companion file nesting
 * (e.g. `package-lock.json` under `package.json`, `foo.test.ts` / `foo.d.ts` under `foo.ts`).
 */
import type { FileWithPath, WorkspaceNode } from '../../types';

export function parseGitignorePatterns(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('!'));
}

function escapeRx(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isPathGitignored(relPath: string, patterns: ReadonlyArray<string>): boolean {
  if (patterns.length === 0) return false;
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const base = norm.split('/').pop() ?? norm;

  for (const raw of patterns) {
    const p = raw.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    if (!p) continue;
    const isDir = raw.endsWith('/');
    const rxStr = p
      .split('**')
      .map((seg) => seg.split('*').map((s) => s.split('?').map(escapeRx).join('[^/]')).join('[^/]*'))
      .join('.*');
    const rx = new RegExp(`^${rxStr}(/|$)`, 'i');
    if (rx.test(norm)) return true;
    if (!p.includes('/') && !isDir) {
      const baseRx = new RegExp(`^${rxStr}$`, 'i');
      if (baseRx.test(base)) return true;
    }
    if (isDir && (norm === p || norm.startsWith(`${p}/`) || norm.includes(`/${p}/`))) {
      return true;
    }
  }
  return false;
}

export function buildGitignoredIdSet(
  nodes: ReadonlyArray<WorkspaceNode>,
  files: ReadonlyArray<FileWithPath>,
  nodePathMap: Map<string, string>
): Set<string> {
  const out = new Set<string>();
  const giFile = files.find((f) => f.path.replace(/\\/g, '/').toLowerCase() === '.gitignore');
  if (!giFile) return out;
  const patterns = parseGitignorePatterns(giFile.content);
  if (patterns.length === 0) return out;
  for (const node of nodes) {
    const p = nodePathMap.get(node.id);
    if (p && p !== '.gitignore' && isPathGitignored(p, patterns)) {
      out.add(node.id);
    }
  }
  return out;
}

const NESTING_RULES: ReadonlyArray<{ parent: string; children: RegExp[] }> = [
  {
    parent: 'package.json',
    children: [/^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|\.npmrc|\.nvmrc)$/i],
  },
  {
    parent: 'tsconfig.json',
    children: [/^tsconfig\..+\.json$/i],
  },
  {
    parent: 'vite.config.ts',
    children: [/^vite\.config\..+\.(ts|js|mjs|cjs)$/i],
  },
];

/**
 * Returns a map from child nodeId -> parent nodeId for sibling companion files
 * (`package-lock.json` -> `package.json`, `foo.test.ts` -> `foo.ts`, `foo.d.ts` -> `foo.ts`).
 */
export function computeNestedCompanionMap(siblings: ReadonlyArray<WorkspaceNode>): Map<string, string> {
  const map = new Map<string, string>();
  const byName = new Map<string, WorkspaceNode>();
  for (const n of siblings) {
    if (n.kind === 'file') byName.set(n.name.toLowerCase(), n);
  }

  for (const n of siblings) {
    if (n.kind !== 'file') continue;
    const lower = n.name.toLowerCase();

    // Explicit config rules
    let matched = false;
    for (const rule of NESTING_RULES) {
      const parent = byName.get(rule.parent);
      if (parent && parent.id !== n.id && rule.children.some((re) => re.test(lower))) {
        map.set(n.id, parent.id);
        matched = true;
        break;
      }
    }
    if (matched) continue;

    // Generic `foo.test.ts`, `foo.spec.ts`, `foo.d.ts`, `foo.js.map` under `foo.ts`/`foo.js`
    const testM = n.name.match(/^(.+?)\.(test|spec|d)\.(ts|tsx|js|jsx)$/i);
    if (testM) {
      for (const ext of [testM[3].toLowerCase(), 'ts', 'tsx', 'js', 'jsx']) {
        const candidate = byName.get(`${testM[1].toLowerCase()}.${ext}`);
        if (candidate && candidate.id !== n.id) {
          map.set(n.id, candidate.id);
          break;
        }
      }
    }
  }
  return map;
}
