import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svelteKitBin = path.join(appRoot, 'node_modules', '@sveltejs', 'kit', 'svelte-kit.js');
const viteBin = path.join(appRoot, 'node_modules', 'vite', 'bin', 'vite.js');

const env = {
  ...process.env,
  NODE_ENV: 'production',
};

function runNodeScript(scriptPath, args) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: appRoot,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runNodeScript(svelteKitBin, ['sync']);
runNodeScript(viteBin, ['build']);
process.stdout.write('[einvault] Built upstream SvelteKit production Node server at build/index.js\n');
