// Review r1 fixture: the serve top process exits at once and leaves a child (same process group) holding the port,
// like pnpm/cmd exiting while node keeps running. The launcher must still kill the child.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const holder = fileURLToPath(new URL('../holder.mjs', import.meta.url));
spawn(process.execPath, [holder, process.argv[2]], { stdio: 'ignore' }).unref();
