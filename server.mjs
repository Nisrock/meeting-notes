import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createHandler } from './api/summary.js'

const files = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/local.js': ['local.js', 'text/javascript'],
  '/examples.js': ['examples.js', 'text/javascript'],
  '/mark.svg': ['mark.svg', 'image/svg+xml']
}

const env = process.argv.includes('--demo') ? { DEMO_MODE: '1' } : process.env
const handler = createHandler(env)
const port = Number(process.env.PORT || 3217)
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (path === '/api/summary') return handler(req, res)
  if (req.method === 'GET' && Object.hasOwn(files, path)) {
    const [file, type] = files[path]
    const body = await readFile(new URL('./public/' + file, import.meta.url)).catch(() => null)
    if (body) {
      res.writeHead(200, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
      })
      return res.end(body)
    }
  }
  res.writeHead(404).end()
})
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'Порт уже занят. Закройте прошлое окно сервера или задайте PORT.' : 'Ошибка запуска сервера.')
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
  console.log('http://127.0.0.1:' + port + '   Ctrl+C для остановки')
  if (env.DEMO_MODE === '1') console.log('ДЕМО. Готовые примеры и разбор по правилам в браузере. Обращений к модели нет.')
  else if (!env.OPENAI_API_KEY?.trim()) console.log('Нет ключа модели. Для просмотра примеров: node server.mjs --demo')
})
