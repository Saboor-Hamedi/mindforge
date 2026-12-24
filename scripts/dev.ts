import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function hasCargoToolchain(): boolean {
  const probe = spawnSync('cargo', ['--version'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  return probe.status === 0;
}

function hasDesktopDisplay(): boolean {
  if (process.platform === 'darwin' || process.platform === 'win32') return true;
  return Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}

const forceWeb = process.argv.includes('--web') || process.env.MF_WEB_ONLY === '1';
const canLaunchTauri = !forceWeb && !process.env.TAURI_ENV_PLATFORM && hasCargoToolchain() && hasDesktopDisplay();

const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const args = canLaunchTauri ? ['run', 'tauri:dev'] : ['run', 'dev:web'];

if (!canLaunchTauri && !forceWeb) {
  console.log('[MF IDE] Rust/Cargo or desktop display not detected — starting web dev server on http://0.0.0.0:3000');
}

const child = spawn(command, args, {
  cwd: ROOT,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    child.kill(sig);
  });
}

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
