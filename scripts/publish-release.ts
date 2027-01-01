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

function execQuiet(cmd: string): string | null {
  try {
    return execSync(cmd, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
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
  const skipGit = args.includes('--skip-git');
  const skipChecks = args.includes('--skip-checks');
  const bumpArg = args.find((a) => !a.startsWith('--')) ?? 'patch';

  const pkgPath = path.join(ROOT, 'package.json');
  const tauriConfPath = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
  const cargoTomlPath = path.join(ROOT, 'src-tauri', 'Cargo.toml');
  const manifestPath = path.join(ROOT, 'release-manifest.json');
  const caskPath = path.join(ROOT, 'Casks', 'mindforge.rb');
  const changelogPath = path.join(ROOT, 'CHANGELOG.md');
  const brainChangelogPath = path.join(ROOT, 'brain', 'changelog.md');

  const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf-8')) as {
    name: string;
    version: string;
    [k: string]: unknown;
  };
  const nextVersion = bumpSemver(pkg.version, bumpArg);
  const tag = `v${nextVersion}`;
  const today = new Date().toISOString();

  const isGitRepo = !skipGit && execQuiet('git rev-parse --is-inside-work-tree') === 'true';
  if (isGitRepo && !dryRun) {
    const existingTag = execQuiet(`git tag -l "${tag}"`);
    if (existingTag === tag) {
      throw new Error(`Git tag "${tag}" already exists. Pass an explicit version (e.g. npm run publish -- minor).`);
    }
  }

  console.log(`\nMINDFORGE Auto-Release Pipeline`);
  console.log(`Current version : ${pkg.version}`);
  console.log(`Target release  : ${tag}${dryRun ? ' (DRY RUN)' : ''}`);

  // 1. Validate TypeScript, test suite, and production build before mutating any files
  if (!skipChecks) {
    run('npm run lint', false);
    run('npm test', false);
    run('npm run build', false);
  }

  const touchedFiles: string[] = [];

  // 2. Bump package.json
  pkg.version = nextVersion;
  if (!dryRun) {
    await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
  }
  touchedFiles.push('package.json');

  // 3. Sync Tauri v2 desktop config (src-tauri/tauri.conf.json & src-tauri/Cargo.toml)
  if (await fileExists(tauriConfPath)) {
    const tauriConf = JSON.parse(await fs.readFile(tauriConfPath, 'utf-8')) as Record<string, unknown>;
    tauriConf.version = nextVersion;
    if (!dryRun) {
      await fs.writeFile(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n', 'utf-8');
    }
    touchedFiles.push('src-tauri/tauri.conf.json');
  }

  if (await fileExists(cargoTomlPath)) {
    const cargoRaw = await fs.readFile(cargoTomlPath, 'utf-8');
    const updatedCargo = cargoRaw.replace(
       /^(\s*version\s*=\s*\x22)[^\x22]+(\x22)/m,
      `$1${nextVersion}$2`
    );
    if (!dryRun) {
      await fs.writeFile(cargoTomlPath, updatedCargo, 'utf-8');
    }
    touchedFiles.push('src-tauri/Cargo.toml');
  }

  // 4. Sync release-manifest.json
  if (await fileExists(manifestPath)) {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8')) as Record<string, any>;
    const repo = manifest.repository || 'Saboor-Hamedi/mindforge';
    manifest.repository = repo;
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
    touchedFiles.push('release-manifest.json');
  }

  // 5. Sync Homebrew Cask & README version badge
  if (await fileExists(caskPath)) {
    const cask = await fs.readFile(caskPath, 'utf-8');
    const updatedCask = cask.replace(/version\s+\x22[^\x22]+\x22/, `version "${nextVersion}"`);
    if (!dryRun) {
      await fs.writeFile(caskPath, updatedCask, 'utf-8');
    }
    touchedFiles.push('Casks/mindforge.rb');
  }

  const readmePath = path.join(ROOT, 'README.md');
  if (await fileExists(readmePath)) {
    const readme = await fs.readFile(readmePath, 'utf-8');
    const updatedReadme = readme.replace(
      /(https:\/\/img\.shields\.io\/badge\/version-)[^-]+(-[A-Za-z0-9]+\.svg)/,
      `$1${nextVersion}$2`
    );
    if (updatedReadme !== readme) {
      if (!dryRun) {
        await fs.writeFile(readmePath, updatedReadme, 'utf-8');
      }
      touchedFiles.push('README.md');
    }
  }

  // 6. Auto-generate CHANGELOG.md bullets from recent commits since last tag
  const prevTag = isGitRepo ? execQuiet('git describe --tags --abbrev=0') : null;
  const rawLog = isGitRepo
    ? execQuiet(prevTag ? `git log ${prevTag}..HEAD --pretty=format:"- %s" -n 15` : 'git log --pretty=format:"- %s" -n 10')
    : null;
  const commitBullets =
    rawLog && rawLog.trim().length > 0
      ? rawLog.trim()
      : '- Cross-platform native release (Windows, macOS, Linux) published via `npm run publish`.';
  const entry = `## ${tag} (${today.slice(0, 10)})\n\n### Highlights\n${commitBullets}\n\n`;
  for (const [clPath, relName, defaultHeader] of [
    [changelogPath, 'CHANGELOG.md', '# Changelog'],
    [brainChangelogPath, 'brain/changelog.md', '# MF IDE Release Notes'],
  ] as const) {
    let existing = `${defaultHeader}\n\n`;
    if (await fileExists(clPath)) {
      existing = await fs.readFile(clPath, 'utf-8');
    }
    const updated = existing.startsWith('# ')
      ? existing.replace(/^# [^\n]+\s*\n*/, `${defaultHeader}\n\n${entry}`)
      : `${defaultHeader}\n\n${entry}${existing}`;
    if (!dryRun) {
      await fs.mkdir(path.dirname(clPath), { recursive: true });
      await fs.writeFile(clPath, updated, 'utf-8');
    }
    touchedFiles.push(relName);
  }

  if (dryRun) {
    console.log(`\n✓ Dry-run passed! Would update: ${touchedFiles.join(', ')} and tag ${tag}.`);
    return;
  }

  // 7. Commit, tag, and push to trigger .github/workflows/release.yml automatically
  if (!isGitRepo) {
    console.log(`\n✓ Updated ${touchedFiles.join(', ')} to ${tag} (no git repository detected — skipped commit/tag/push).`);
    return;
  }

  run(`git add ${touchedFiles.join(' ')}`, false);
  run(`git commit -m "chore(release): ${tag}"`, false);
  run(`git tag -a ${tag} -m "MINDFORGE IDE ${tag}"`, false);

  const hasRemote = Boolean(execQuiet('git remote'));
  const branch = execQuiet('git branch --show-current') || 'master';
  if (!skipPush && hasRemote) {
    run(`git push origin ${branch} ${tag}`, false);
    console.log(`\n✓ Released ${tag}! GitHub Actions is now building Windows, macOS, and Linux installers.`);
  } else if (!hasRemote) {
    console.log(
      `\n✓ Created local release commit & tag ${tag} (no git remote configured yet; add a remote and run \`git push --follow-tags\`).`
    );
  } else {
    console.log(`\n✓ Created local release commit & tag ${tag} (--no-push enabled).`);
  }
}

main().catch((err) => {
  console.error('\nRelease failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
