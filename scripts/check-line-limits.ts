/**
 * @file scripts/check-line-limits.ts
 * @description Repository line-limit audit script checking all `.ts` and `.tsx`
 * files under `src/` against the 700-line modularization standard.
 *
 * Usage:
 *   npm run check:lines              # report summary + offenders (exit 0)
 *   tsx scripts/check-line-limits.ts --strict   # fail CI if any file exceeds limit
 */
import fs from 'node:fs';
import path from 'node:path';

const MAX_LINES = 700;
const SRC_DIR = path.resolve(process.cwd(), 'src');
const STRICT = process.argv.includes('--strict');

interface FileStat {
  filePath: string;
  lines: number;
}

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function countLines(filePath: string): number {
  const raw = fs.readFileSync(filePath, 'utf-8');
  if (raw.length === 0) return 0;
  return raw.split('\n').length;
}

const files = walkTsFiles(SRC_DIR);
const stats: FileStat[] = files
  .map((f) => ({
    filePath: path.relative(process.cwd(), f),
    lines: countLines(f),
  }))
  .sort((a, b) => b.lines - a.lines);

const offenders = stats.filter((s) => s.lines > MAX_LINES);
const maxSeen = stats[0];

console.log(`Scanned ${stats.length} TypeScript files under src/ (limit: ${MAX_LINES} lines).`);
if (maxSeen) {
  console.log(`Largest file: ${maxSeen.filePath} (${maxSeen.lines} lines).`);
}

if (offenders.length === 0) {
  console.log('All files under src/ are within the 700-line limit.');
  process.exit(0);
}

console.log(`\n${offenders.length} file(s) exceed ${MAX_LINES} lines:`);
for (const off of offenders) {
  console.log(`  ${String(off.lines).padStart(5)}  ${off.filePath}`);
}

if (STRICT) {
  process.exit(1);
}
