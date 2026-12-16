// Review r1 fixture: a build that exits 0 but leaves a child holding port argv[2].
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const holder = fileURLToPath(new URL('../holder.mjs', import.meta.url));
spawn(process.execPath, [holder, process.argv[2]], { stdio: 'ignore' }).unref();
setTimeout(() => process.exit(0), 300);
