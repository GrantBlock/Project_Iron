// Review r1 fixture: serves on argv[2] and takes 1.5 s to exit after SIGTERM (still holding the port meanwhile).
import http from 'node:http';
http.createServer((req, res) => { res.end('slowstop-ok'); }).listen(Number(process.argv[2]), '127.0.0.1');
process.on('SIGTERM', () => setTimeout(() => process.exit(0), 1500));
