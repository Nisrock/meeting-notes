import test from 'node:test'
import assert from 'node:assert/strict'
import { localBrief } from '../public/local.js'

test('Локальный режим отличает дату выпуска от сроков отдельных поручений', () => {
  const result = localBrief('Решили выпустить обновление в четверг. Варя подготовит макет, Саша проверит форму.')
  assert.equal(result.mode, 'local')
  assert.equal(result.summary, 'Решили выпустить обновление в четверг.')
  assert.deepEqual(result.tasks.map(t => [t.owner, t.due, t.action]), [
    ['Варя', null, 'Подготовить макет'], ['Саша', null, 'Проверить форму']
  ])
})

test('Срок и имя берутся из своей цитаты, неизвестный исполнитель остаётся пустым', () => {
  const text = 'Ирина отправит договор до среды. Нужно проверить счёт. Следующая встреча в пятницу.'
  assert.deepEqual(localBrief(text).tasks, [
    { action: 'Отправить договор', owner: 'Ирина', due: 'до среды', quote: 'Ирина отправит договор до среды' },
    { action: 'Проверить счёт', owner: null, due: null, quote: 'Нужно проверить счёт' }
  ])
})

test('Не превращаем вопросы, отрицания и условные обещания в задачи', () => {
  const text = 'Лена подготовит макет? Не нужно обновлять отчёт. Если договор подпишут, Игорь позвонит клиенту.'
  assert.deepEqual(localBrief(text).tasks, [])
})

test('Одинаковое поручение не дублируется. Дата не обрывается на точках', () => {
  const text = 'Олег проверит отчёт к 12.01.2027.\nОлег проверит отчёт к 12.01.2027.'
  const { tasks } = localBrief(text)
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].due, 'к 12.01.2027')
  assert.ok(text.includes(tasks[0].quote))
})

test('Из разговора без поручений можно взять выдержку, не придумывая задачи', () => {
  const result = localBrief('Обсудили отзывы первых покупателей. Изменений пока нет.')
  assert.equal(result.summary, 'Обсудили отзывы первых покупателей.')
  assert.deepEqual(result.tasks, [])
})
