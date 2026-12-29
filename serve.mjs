import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const mime = {
  '.wasm': 'application/wasm',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.html': 'text/html',
  '.txt': 'text/plain',
}
const port = Number(process.env.PORT) || 4174
http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    if (!/^[a-zA-Z0-9_.-]+$/.test(file) || !mime[path.extname(file)] || !fs.existsSync('dist/' + file)) {
      res.writeHead(404).end('Not found')
      return
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)], 'Cache-Control': 'no-store' })
    fs.createReadStream('dist/' + file).pipe(res)
  })
  .listen(port, '127.0.0.1', () => console.log('Local: http://127.0.0.1:' + port + '/'))
