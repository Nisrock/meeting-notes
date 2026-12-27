// Только для демо. Возвращаем выдержки из текста и явно выраженные поручения.
// За пределами этого словаря оставляем исходную фразу в обзоре, без догадок.
const verbs = new Map(Object.entries({
  подготовит: 'Подготовить', проверит: 'Проверить', отправит: 'Отправить',
  пришлёт: 'Прислать', пришлет: 'Прислать', передаст: 'Передать', напишет: 'Написать',
  соберёт: 'Собрать', соберет: 'Собрать', сделает: 'Сделать', обновит: 'Обновить',
  согласует: 'Согласовать', уточнит: 'Уточнить', оформит: 'Оформить',
  позвонит: 'Позвонить', свяжется: 'Связаться', назначит: 'Назначить',
  покажет: 'Показать', добавит: 'Добавить', исправит: 'Исправить',
  проведёт: 'Провести', проведет: 'Провести', протестирует: 'Протестировать',
  запустит: 'Запустить', подпишет: 'Подписать', вышлет: 'Выслать',
  выгрузит: 'Выгрузить', настроит: 'Настроить', опубликует: 'Опубликовать'
}))
const named = /^([А-ЯЁ][а-яё-]+)\s+([а-яё]+)\s+(.+)$/u
const neutral = /^(?:нужно|надо|необходимо|осталось|поручили)\s+(?:также\s+)?([а-яё-]+(?:ть|ти|ться|тись))\s+(.+)$/iu
const notOwner = /^(?:Он|Она|Кто|Кто-то|Это|Затем|Завтра|Сегодня|Позже|Также|После|Сначала|Далее|Потом|Система|Приложение|Сервис|Бот|Сайт|Сервер)$/u
const dueAtEnd = /(?:^|\s)((?:(?:до|к|в|во|на)\s+)?(?:завтра|сегодня|послезавтра|утру|вечеру|понедельник[ау]?|вторник[ау]?|сред[уеы]|четверг[ау]?|пятниц[уеы]|суббот[уеы]|воскресень[еяю]|[0-2]?\d:[0-5]\d|\d{1,2}\.\d{1,2}(?:\.\d{4})?|\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)))(?:[.])?$/iu

function asTask(quote) {
  if (quote.length > 420 || /(?:^|\s)(?:не|если|возможно|может|отменили)(?:\s|$)/iu.test(quote)) return
  let owner = null
  let action
  const pair = quote.match(named)
  const plain = quote.match(neutral)
  if (plain) {
    action = plain[1][0].toUpperCase() + plain[1].slice(1) + ' ' + plain[2]
  } else if (pair && !notOwner.test(pair[1]) && verbs.has(pair[2])) {
    owner = pair[1]
    action = verbs.get(pair[2]) + ' ' + pair[3]
  } else return
  const date = action.match(dueAtEnd)
  if (date) action = action.slice(0, date.index).trim()
  return { action, owner, due: date?.[1] ?? null, quote }
}

export function localBrief(text) {
  const lines = text.trim().split(/[\r\n;]+|(?<=[.!?…])\s+/u)
  const tasks = []
  const seen = new Set()
  const highlights = []
  for (let line of lines) {
    line = line.trim().replace(/\s+/gu, ' ').replace(/^[-•]\s*/u, '')
    if (!line || line.endsWith('?')) continue
    line = line.replace(/[.!…]+$/u, '')
    if (!line) continue
    const decision = /(?:^|\s)(?:решили|договорились|утвердили|перенесли|согласовали|отменили)(?:\s|,|$)/iu.test(line)
    const discussion = /^(?:обсудили|поговорили|рассмотрели|следующая встреча|релиз|запуск)\s/iu.test(line)
    highlights.push({ line, rank: decision ? 2 : discussion ? 1 : 0 })
    if (/(?:^|\s)(?:если|возможно|отменили|передумали)(?:\s|,|$)/iu.test(line)) continue
    for (const fragment of line.split(/,\s*(?=(?:[А-ЯЁ][а-яё-]+|а|и|нужно|надо|необходимо)\s)|\s+и\s+(?=[А-ЯЁ][а-яё-]+\s+[а-яё]+\s)/u)) {
      const quote = fragment.trim().replace(/^(?:и|а|затем)\s+/iu, '')
      if (seen.has(quote) || tasks.length >= 60) continue
      const task = asTask(quote)
      if (task) {
        seen.add(quote)
        tasks.push(task)
      }
    }
  }
  const ranked = highlights.sort((a, b) => b.rank - a.rank)
  const selected = ranked[0]?.rank ? ranked.filter(item => item.rank) : ranked
  const excerpts = selected.slice(0, 2).map(({ line }) => line.length > 200 ? line.slice(0, 197) + '…' : line + '.')
  return { mode: 'local', summary: excerpts.join(' ') || 'В тексте нет законченных фраз.', tasks }
}
