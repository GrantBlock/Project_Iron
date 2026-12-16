import http from 'node:http';
http.createServer((req, res) => { res.end('slow-ok'); }).listen(Number(process.argv[2]), '127.0.0.1');
