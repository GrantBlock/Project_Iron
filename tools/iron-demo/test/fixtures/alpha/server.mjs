// Fixture serve: tiny HTTP server on 127.0.0.1:<argv[2]>.
import http from 'node:http';
const port = Number(process.argv[2]);
http.createServer((req, res) => { res.end('alpha-ok'); }).listen(port, '127.0.0.1');
