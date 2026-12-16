// Servidor de pruebas en el Mac (no se despliega). Sirve web/ como Netlify, con la
// misma CSP. El panel es abierto: no hay login que emular.
// Uso: node dev/servidor.js [puerto]
const http = require('http');
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..', 'web');
const PUERTO = Number(process.argv[2] || 8840);
const CSP = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8').match(/Content-Security-Policy = "([^"]+)"/)[1].replace('; upgrade-insecure-requests', '');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ruta = decodeURIComponent(url.pathname);
  let f = path.normalize(path.join(RAIZ, ruta === '/' ? '/index.html' : ruta));
  if (!f.startsWith(RAIZ)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, datos) => {
    if (err) {
      if (!path.extname(ruta)) { res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Security-Policy': CSP }); return res.end(fs.readFileSync(path.join(RAIZ, 'index.html'))); }
      res.writeHead(404); return res.end('no existe');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP });
    res.end(datos);
  });
}).listen(PUERTO, '127.0.0.1', () => console.log(`SIBOL Licitaciones (pruebas) en http://127.0.0.1:${PUERTO}/`));
