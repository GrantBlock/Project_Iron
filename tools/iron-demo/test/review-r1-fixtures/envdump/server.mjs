// Review r1 fixture: answers with the names of its environment variables.
import http from 'node:http';
http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(Object.keys(process.env))); })
  .listen(Number(process.argv[2]), '127.0.0.1');
