// Fixture serve whose child holds the port; the parent itself never listens.
// Stop must kill the child too, or the port stays busy.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const child = path.join(path.dirname(fileURLToPath(import.meta.url)), 'child.mjs');
spawn(process.execPath, [child, process.argv[2]], { stdio: 'ignore' });
setInterval(() => {}, 1000);
