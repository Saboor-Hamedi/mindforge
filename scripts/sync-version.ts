import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function syncVersionFromPackageJson(silent = false): Promise<{ version: string; updated: string[] }> {
  const pkgPath = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf-8')) as { version: string };
  const version = pkg.version?.trim();
  if (!version || !/^\d+\.\d+\.\d+/.test(version)) {
    throw new Error(`Invalid version "${version}" in package.json`);
  }
  const tag = `v${version}`;
  const updated: string[] = [];

  // 1. src-tauri/tauri.conf.json
  const tauriConfPath = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
  if (await exists(tauriConfPath)) {
    const raw = await fs.readFile(tauriConfPath, 'utf-8');
    const conf = JSON.parse(raw) as Record<string, unknown>;
    if (conf.version !== version) {
      conf.version = version;
      await fs.writeFile(tauriConfPath, JSON.stringify(conf, null, 2) + '\n', 'utf-8');
      updated.push('src-tauri/tauri.conf.json');
    }
  }

  // 2. src-tauri/Cargo.toml
  const cargoPath = path.join(ROOT, 'src-tauri', 'Cargo.toml');
  if (await exists(cargoPath)) {
    const raw = await fs.readFile(cargoPath, 'utf-8');
    const next = raw.replace(/^(\s*version\s*=\s*")[^"]+(")/m, `$1${version}$2`);
    if (next !== raw) {
      await fs.writeFile(cargoPath, next, 'utf-8');
      updated.push('src-tauri/Cargo.toml');
    }
  }

  // 3. release-manifest.json
  const manifestPath = path.join(ROOT, 'release-manifest.json');
  if (await exists(manifestPath)) {
    const raw = await fs.readFile(manifestPath, 'utf-8');
    const manifest = JSON.parse(raw) as Record<string, any>;
    const repo = manifest.repository || 'Saboor-Hamedi/mindforge';
    const nextDmgName = `MINDFORGE-${version}-universal.dmg`;
    const nextDmgUrl = `https://github.com/${repo}/releases/download/${tag}/${nextDmgName}`;
    const nextPkgName = `MINDFORGE-${version}-universal.pkg`;
    const nextPkgUrl = `https://github.com/${repo}/releases/download/${tag}/${nextPkgName}`;
    const changed =
      manifest.version !== version ||
      manifest.artifacts?.macosUniversalDmg?.filename !== nextDmgName ||
      manifest.artifacts?.macosUniversalDmg?.url !== nextDmgUrl ||
      manifest.artifacts?.macosUniversalPkg?.filename !== nextPkgName ||
      manifest.artifacts?.macosUniversalPkg?.url !== nextPkgUrl;
    if (changed) {
      manifest.version = version;
      if (manifest.artifacts?.macosUniversalDmg) {
        manifest.artifacts.macosUniversalDmg.filename = nextDmgName;
        manifest.artifacts.macosUniversalDmg.url = nextDmgUrl;
      }
      if (manifest.artifacts?.macosUniversalPkg) {
        manifest.artifacts.macosUniversalPkg.filename = nextPkgName;
        manifest.artifacts.macosUniversalPkg.url = nextPkgUrl;
      }
      await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
      updated.push('release-manifest.json');
    }
  }

  // 4. Casks/mindforge.rb
  const caskPath = path.join(ROOT, 'Casks', 'mindforge.rb');
  if (await exists(caskPath)) {
    const raw = await fs.readFile(caskPath, 'utf-8');
    const next = raw.replace(/version\s+"[^"]+"/, `version "${version}"`);
    if (next !== raw) {
      await fs.writeFile(caskPath, next, 'utf-8');
      updated.push('Casks/mindforge.rb');
    }
  }

  // 5. README.md version badge
  const readmePath = path.join(ROOT, 'README.md');
  if (await exists(readmePath)) {
    const raw = await fs.readFile(readmePath, 'utf-8');
    const next = raw.replace(
      /(https:\/\/img\.shields\.io\/badge\/version-)[^-]+(-[A-Za-z0-9]+\.svg)/,
      `$1${version}$2`
    );
    if (next !== raw) {
      await fs.writeFile(readmePath, next, 'utf-8');
      updated.push('README.md');
    }
  }

  if (!silent && updated.length > 0) {
    console.log(`[sync-version] Synced v${version} → ${updated.join(', ')}`);
  }
  return { version, updated };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncVersionFromPackageJson().catch((err) => {
    console.error('[sync-version] Failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
