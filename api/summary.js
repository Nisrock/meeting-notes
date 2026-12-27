import { examples, limit } from '../public/examples.js'
import { Problem, summarize, validate } from '../lib/model.js'

async function readBody(req) {
  if (typeof req.body === 'object') return req.body
  let raw = req.body
  if (raw === undefined) {
    let size = 0
    const chunks = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > 80000) throw new Problem(413, 'Слишком большой запрос. Сократите текст.')
      chunks.push(chunk)
    }
    raw = Buffer.concat(chunks).toString('utf8')
  }
  try {
    return JSON.parse(raw)
  } catch {
    throw new Problem(400, 'Не удалось прочитать текст встречи.')
  }
}

// Простое ограничение на экземпляр. Лимит расходов на хостинге нужен отдельно.
function throttle() {
  let start = Date.now()
  let count = 0
  return () => {
    if (Date.now() - start >= 60000) {
      start = Date.now()
      count = 0
    }
    if (++count > 12) throw new Problem(429, 'Слишком много запросов. Повторите через минуту.')
  }
}

export function createHandler(env, request = fetch) {
  const demo = env.DEMO_MODE === '1'
  const gateway = env.USE_VERCEL_GATEWAY === '1' && env.VERCEL === '1'
  const checkRate = throttle()
  return async function handler(req, res) {
    const respond = (status, data) => {
      res.statusCode = status
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(data))
    }
    try {
      // Токен проекта доступен только внутри функции Vercel и не попадает в клиент.
      const access = gateway
        ? req.headers['x-vercel-oidc-token'] || env.VERCEL_OIDC_TOKEN
        : env.OPENAI_API_KEY
      const mode = demo ? 'demo' : access?.trim() ? 'live' : 'missing'
      if (req.method === 'GET') {
        return respond(200, { mode, ...(gateway && mode === 'live' ? { gateway: true } : {}) })
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST')
        throw new Problem(405, 'Метод не поддерживается.')
      }
      if (req.headers['sec-fetch-site'] === 'cross-site') throw new Problem(403, 'Откройте приложение напрямую.')
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        throw new Problem(415, 'Нужен запрос в формате JSON.')
      }
      const data = await readBody(req)
      const text = typeof data?.text === 'string' ? data.text.trim() : ''
      if (!text) throw new Problem(400, 'Вставьте текст встречи.')
      if (text.length > limit) throw new Problem(413, 'Сократите текст до 12 000 знаков.')
      if (mode === 'missing') throw new Problem(503, 'Сервис пока не подключён к модели.')
      if (data.mode !== mode) throw new Problem(409, 'Режим изменился. Скопируйте текст и обновите страницу.')
      if (demo) {
        const sample = examples.find(item => item.text === text)
        if (!sample) throw new Problem(422, 'В демо доступны только готовые примеры. Выберите один из списка.')
        return respond(200, { mode, ...validate(sample.result, text) })
      }
      checkRate()
      const result = await summarize(text, {
        key: access.trim(), model: env.OPENAI_MODEL?.trim(), gateway
      }, request)
      return respond(200, { mode, ...result })
    } catch (error) {
      const known = error instanceof Problem
      respond(known ? error.status : 500, {
        error: known ? error.message : 'Ошибка обработки. Попробуйте ещё раз.'
      })
    }
  }
}

export default createHandler(process.env)
