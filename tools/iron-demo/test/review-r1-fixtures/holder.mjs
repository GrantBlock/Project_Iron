// Review r1 fixture: holds port argv[2] on 127.0.0.1 until killed.
import http from 'node:http';
http.createServer((req, res) => { res.end('holder-ok'); }).listen(Number(process.argv[2]), '127.0.0.1');
