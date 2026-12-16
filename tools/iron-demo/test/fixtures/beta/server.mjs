// Fixture serve with no build and no package.json (version must be null).
import http from 'node:http';
const port = Number(process.argv[2]);
http.createServer((req, res) => { res.end('beta-ok'); }).listen(port, '127.0.0.1');
