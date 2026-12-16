// Must never run: writes a marker file (argv[3]) if it does.
import fs from 'node:fs';
fs.writeFileSync(process.argv[3], 'serve ran');
