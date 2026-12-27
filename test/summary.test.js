import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandler } from '../api/summary.js'
import { validate } from '../lib/model.js'
import { examples, limit } from '../public/examples.js'

const example = examples[0]
const live = { OPENAI_API_KEY: 'fake-for-test', OPENAI_MODEL: 'test-model' }
const body = { mode: 'live', text: example.text }
const response = (result = example.result) => Response.json({
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }]
})

async function call(handler, data, method = 'POST', type = 'application/json', headers = {}) {
  const req = { body: data, method, headers: { 'content-type': type, ...headers } }
  const res = { setHeader() {}, end(str) { this.data = JSON.parse(str) } }
  await handler(req, res)
  return { status: res.statusCode, data: res.data }
}

test('Имя модели и ключ не возвращаются в конфигурации', async () => {
  const info = await call(createHandler(live, null), null, 'GET')
  assert.deepEqual(info, { status: 200, data: { mode: 'live' } })
})

test('Плохой запрос отклоняется до вызова модели', async () => {
  let called = 0
  const handler = createHandler(live, () => { called++ })
  for (const input of [null, '{}', '{', {text: []}, {text: ' \t \n'}]) {
    assert.equal((await call(handler, input)).status, 400)
  }
  assert.equal((await call(handler, { ...body, text: 'я'.repeat(limit + 1) })).status, 413)
  assert.equal((await call(handler, body, 'PUT')).status, 405)
  assert.equal((await call(handler, body, 'POST', 'text/plain')).status, 415)
  assert.equal((await call(handler, { ...body, mode: 'demo' })).status, 409)
  assert.equal(called, 0)
})

test('Три готовые встречи доступны в демо, произвольный текст отклоняется', async () => {
  const handler = createHandler({ ...live, DEMO_MODE: '1' }, null)
  for (const { text, result } of examples) {
    const answer = await call(handler, { text, mode: 'demo' })
    assert.deepEqual(answer, { status: 200, data: { mode: 'demo', ...result } })
  }
  assert.equal((await call(handler, { text: 'Чужой текст', mode: 'demo' })).status, 422)
})

test('Без ключа обычный режим не подменяет ИИ примером', async () => {
  assert.equal((await call(createHandler({}, null), body)).status, 503)
})

test('Вне Vercel клиент не может включить шлюз собственным заголовком', async () => {
  const handler = createHandler({ USE_VERCEL_GATEWAY: '1' }, null)
  const res = await call(handler, body, 'POST', 'application/json', { 'x-vercel-oidc-token': 'test-only' })
  assert.equal(res.status, 503)
})

test('Шлюз использует доступ текущего вызова, не раскрывает его и не берёт ключ OpenAI', async () => {
  const config = { ...live, VERCEL: '1', USE_VERCEL_GATEWAY: '1' }
  const auth = { 'x-vercel-oidc-token': 'unit-test-oidc' }
  const calls = []
  const handler = createHandler(config, async (url, opt) => {
    calls.push([url, opt.headers.Authorization, JSON.parse(opt.body).model])
    return response()
  })
  assert.equal((await call(handler, body)).status, 503)
  const info = await call(handler, null, 'GET', 'application/json', auth)
  assert.deepEqual(info.data, { mode: 'live', gateway: true })
  const result = await call(handler, body, 'POST', 'application/json', auth)
  assert.deepEqual(result.data, { mode: 'live', ...example.result })
  assert.deepEqual(calls, [['https://ai-gateway.vercel.sh/v1/chat/completions', 'Bearer unit-test-oidc', 'openai/test-model']])
})

test('Запросы с другого сайта не вызывают модель. Лимит оплаты не подменяется примером', async () => {
  let count = 0
  const handler = createHandler(live, () => { count++; return new Response(null, { status: 402 }) })
  const external = await call(handler, body, 'POST', 'application/json', { 'sec-fetch-site': 'cross-site' })
  assert.equal(external.status, 403)
  const res = await call(handler, body)
  assert.equal(res.status, 503)
  assert.match(res.data.error, /квота/)
  assert.equal(count, 1)
})

test('Один запрос, текст изолирован от инструкции, ответ по схеме', async () => {
  const calls = []
  const handler = createHandler(live, async (url, options) => {
    calls.push({ url, payload: JSON.parse(options.body) })
    return response()
  })
  const result = await call(handler, JSON.stringify(body))
  assert.deepEqual(result, { status: 200, data: { mode: 'live', ...example.result } })
  assert.equal(calls.length, 1)
  const { payload } = calls[0]
  assert.equal(payload.model, 'test-model')
  assert.equal(payload.messages[1].content, body.text)
  assert.equal(payload.messages[1].role, 'user')
  assert.equal(payload.response_format.json_schema.strict, true)
  assert.equal(payload.store, false)
})

test('Дата выпуска и чужое имя не переходят на задачу', () => {
  const candidate = structuredClone(example.result)
  candidate.tasks[0].owner = 'Борис'
  candidate.tasks[0].due = 'в пятницу'
  candidate.tasks[1].due = 'пятницу'
  const [design, check] = validate(candidate, example.text).tasks
  assert.equal(design.owner, null)
  assert.equal(design.due, null)
  assert.equal(check.owner, 'Борис')
  assert.equal(check.due, null)
})

test('Сохраняются только явно указанные поля. Разрывы строк допустимы', () => {
  const { text, result } = examples[1]
  const [first, second] = validate(result, text.replaceAll(' ', '\n')).tasks
  assert.equal(first.owner, 'Мария')
  assert.equal(first.due, 'до четверга')
  assert.equal(second.owner, null)
  assert.equal(second.due, null)
})

test('Часть имени не считается совпадением', () => {
  const candidate = structuredClone(example.result)
  candidate.tasks[0].owner = 'ня'
  assert.equal(validate(candidate, example.text).tasks[0].owner, null)
})

test('Обсуждение без задач', async () => {
  const { text, result } = examples[2]
  const handler = createHandler(live, async () => response(result))
  const reply = await call(handler, { text, mode: 'live' })
  assert.deepEqual(reply.data.tasks, [])
})

test('Вымышленная цитата, смешанные предложения, неверная структура', () => {
  for (const quote of ['Другая дата', example.text, '']) {
    const candidate = structuredClone(example.result)
    candidate.tasks[0].quote = quote
    assert.throws(() => validate(candidate, example.text), { status: 502 })
  }
  for (const data of [null, {}, { summary: '', tasks: [] }, { summary: 'текст', tasks: [null] }]) {
    assert.throws(() => validate(data, example.text), { status: 502 })
  }
})

test('Сбой, тайм-аут, обрыв и повторная попытка. Секреты не попадают в ошибку', async () => {
  const attempts = [
    () => new Response(live.OPENAI_API_KEY, { status: 401 }),
    () => new Response(null, { status: 429 }),
    () => { throw new DOMException('deadline', 'TimeoutError') },
    () => { throw new Error(live.OPENAI_API_KEY) },
    () => new Response('oops'),
    () => Response.json({ choices: [{ finish_reason: 'length' }] }),
    () => response()
  ]
  const handler = createHandler(live, async () => attempts.shift()())
  for (const status of [502, 429, 504, 502, 502, 502, 200]) {
    const answer = await call(handler, body)
    assert.equal(answer.status, status)
    assert.equal(JSON.stringify(answer.data).includes(live.OPENAI_API_KEY), false)
  }
})

test('Ограничение числа запросов на один экземпляр', async () => {
  const handler = createHandler(live, async () => response())
  for (let i = 0; i < 12; i++) assert.equal((await call(handler, body)).status, 200)
  assert.equal((await call(handler, body)).status, 429)
})
