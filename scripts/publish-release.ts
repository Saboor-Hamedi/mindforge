import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function run(cmd: string, dryRun = false): string {
  console.log(`\n→ ${cmd}`);
  if (dryRun) {
    console.log('  [dry-run skipped]');
    return '';
  }
  return execSync(cmd, { cwd: ROOT, stdio: 'inherit' })?.toString() ?? '';
}

function bumpSemver(current: string, bump: string): string {
  if (/^\d+\.\d+\.\d+$/.test(bump)) return bump;
  const parts = current.split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    throw new Error(`Invalid current version "${current}" in package.json`);
  }
  const [maj, min, pat] = parts;
  if (bump === 'major') return `${maj + 1}.0.0`;
  if (bump === 'minor') return `${maj}.${min + 1}.0`;
  if (bump === 'patch') return `${maj}.${min}.${pat + 1}`;
  throw new Error(`Unknown version bump "${bump}". Use patch, minor, major, or X.Y.Z.`);
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const skipPush = args.includes('--no-push');
  const bumpArg = args.find((a) => !a.startsWith('--')) ?? 'patch';

  const pkgPath = path.join(ROOT, 'package.json');
  const manifestPath = path.join(ROOT, 'release-manifest.json');
  const caskPath = path.join(ROOT, 'Casks', 'mindforge.rb');
  const changelogPath = path.join(ROOT, 'CHANGELOG.md');

  const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf-8')) as {
    name: string;
    version: string;
    [k: string]: unknown;
  };
  const nextVersion = bumpSemver(pkg.version, bumpArg);
  const tag = `v${nextVersion}`;
  const today = new Date().toISOString();

  console.log(`\nMINDFORGE Auto-Release Pipeline`);
  console.log(`Current version : ${pkg.version}`);
  console.log(`Target release  : ${tag}${dryRun ? ' (DRY RUN)' : ''}`);

  // 1. Validate TypeScript & production build before touching git
  run('npm run lint', dryRun);
  run('npm run build', dryRun);

  // 2. Bump package.json
  pkg.version = nextVersion;
  if (!dryRun) {
    await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
  }

  // 3. Sync release-manifest.json
  try {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8')) as Record<string, any>;
    const repo = manifest.repository || 'mindforge-ide/mindforge';
    manifest.version = nextVersion;
    manifest.releasedAt = today;
    if (manifest.artifacts?.macosUniversalDmg) {
      manifest.artifacts.macosUniversalDmg.filename = `MINDFORGE-${nextVersion}-universal.dmg`;
      manifest.artifacts.macosUniversalDmg.url = `https://github.com/${repo}/releases/download/${tag}/MINDFORGE-${nextVersion}-universal.dmg`;
    }
    if (manifest.artifacts?.macosUniversalPkg) {
      manifest.artifacts.macosUniversalPkg.filename = `MINDFORGE-${nextVersion}-universal.pkg`;
      manifest.artifacts.macosUniversalPkg.url = `https://github.com/${repo}/releases/download/${tag}/MINDFORGE-${nextVersion}-universal.pkg`;
    }
    if (!dryRun) {
      await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
    }
  } catch {
    console.warn('Warning: release-manifest.json not found — skipping manifest update.');
  }

  // 4. Sync Homebrew Cask version
  try {
    const cask = await fs.readFile(caskPath, 'utf-8');
    const updatedCask = cask.replace(/version\s+"[^"]+"/, `version "${nextVersion}"`);
    if (!dryRun) {
      await fs.writeFile(caskPath, updatedCask, 'utf-8');
    }
  } catch {
    // Optional if Cask removed
  }

  // 5. Update CHANGELOG.md
  const entry = `## ${tag} (${today.slice(0, 10)})\n\n- Automated release published via \`npm run publish\`.\n- Universal macOS (Apple Silicon arm64 + Intel x86_64) packages built by GitHub Actions.\n\n`;
  let existingChangelog = '# Changelog\n\n';
  try {
    existingChangelog = await fs.readFile(changelogPath, 'utf-8');
  } catch {
    // Create new changelog
  }
  const updatedChangelog = existingChangelog.startsWith('# Changelog')
    ? existingChangelog.replace(/^# Changelog\s*\n*/, `# Changelog\n\n${entry}`)
    : `# Changelog\n\n${entry}${existingChangelog}`;
  if (!dryRun) {
    await fs.writeFile(changelogPath, updatedChangelog, 'utf-8');
  }

  // 6. Commit, tag, and push to trigger .github/workflows/release.yml automatically
  run('git add package.json release-manifest.json Casks/mindforge.rb CHANGELOG.md', dryRun);
  run(`git commit -m "chore(release): ${tag}"`, dryRun);
  run(`git tag -a ${tag} -m "MINDFORGE IDE ${tag}"`, dryRun);

  if (!skipPush) {
    run('git push --follow-tags', dryRun);
    console.log(`\n✓ Released ${tag}! GitHub Actions CI/CD is now building & publishing macOS Universal packages.`);
  } else {
    console.log(`\n✓ Created local release commit & tag ${tag} (--no-push enabled).`);
  }
}

main().catch((err) => {
  console.error('\nRelease failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
