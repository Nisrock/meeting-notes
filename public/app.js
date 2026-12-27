import { examples, limit } from './examples.js'
import { localBrief } from './local.js'

const $ = id => document.getElementById(id)
const source = $('source')
const go = $('go')
const menu = $('samples')
let mode
let current
let copyTimer

function element(tag, value, parent) {
  const node = document.createElement(tag)
  node.textContent = value
  parent.append(node)
  return node
}

function message(text = '') {
  $('error').hidden = !text
  $('error').textContent = text
}

function state(id) {
  for (const name of ['empty', 'busy', 'result']) $(name).hidden = id !== name
  const waiting = id === 'busy'
  source.readOnly = waiting
  go.disabled = waiting
  $('sample').disabled = waiting
  $('clear').disabled = waiting || !source.value
  $('copy').hidden = id !== 'result'
  $('goText').textContent = waiting ? 'Обрабатываем…' : 'Подвести итоги'
  $('announcement').textContent = waiting ? 'Разбираем встречу' : ''
}

function changed() {
  current = null
  $('outLabel').textContent = 'Результат'
  $('count').textContent = source.value.length.toLocaleString('ru') + ' / 12 000'
  $('count').classList.toggle('over', source.value.length > limit)
  source.removeAttribute('aria-invalid')
  $('copy').querySelector('span').textContent = 'Копировать'
  $('tasks').replaceChildren()
  $('summary').textContent = ''
  message()
  state('empty')
}

function toggleMenu(open) {
  menu.hidden = !open
  $('sample').setAttribute('aria-expanded', String(open))
}

function replace(text) {
  toggleMenu(false)
  if (source.value.trim() && text && !examples.some(e => e.text === source.value)
      && !confirm('Заменить ваш текст встречи примером?')) return
  source.value = text
  changed()
  source.focus()
}

for (const sample of examples) {
  const button = element('button', sample.title, menu)
  button.type = 'button'
  button.onclick = () => replace(sample.text)
}
$('sample').onclick = () => toggleMenu(menu.hidden)
document.addEventListener('click', e => {
  if (!e.target.closest('.picker')) toggleMenu(false)
})
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !menu.hidden) {
    toggleMenu(false)
    $('sample').focus()
  }
})
$('clear').onclick = () => replace('')
$('about').onclick = () => $('help').showModal()
$('close').onclick = () => $('help').close()
source.addEventListener('input', changed)
source.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    if (!go.disabled) $('editor').requestSubmit()
  }
})

function locateQuote(quote) {
  // Сервер склеивает пробелы. Возвращаем выделение в исходные координаты.
  const chunks = quote.split(' ').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const match = new RegExp(chunks.join('\\s+'), 'u').exec(source.value)
  if (!match) return
  source.focus({ preventScroll: true })
  source.setSelectionRange(match.index, match.index + match[0].length)
  source.scrollIntoView({ block: 'nearest' })
  $('announcement').textContent = 'Фраза выделена в расшифровке'
}

function render(result) {
  current = result
  const local = result.mode === 'local'
  $('outLabel').textContent = local ? 'Черновик без ИИ' : 'Результат'
  $('summaryLabel').textContent = local ? 'Главные фразы' : 'Резюме встречи'
  $('none').textContent = local ? 'Явных поручений не найдено. Проверьте текст вручную.' : 'Задачи на встрече не обсуждали.'
  $('summary').textContent = result.summary
  $('total').textContent = result.tasks.length
  $('none').hidden = result.tasks.length !== 0
  $('tasks').replaceChildren()
  for (const task of result.tasks) {
    const item = element('li', '', $('tasks'))
    element('strong', task.action, item)
    if (task.owner || task.due) {
      const meta = element('div', '', item)
      meta.className = 'meta'
      for (const [key, icon] of [['owner', 'personIcon'], ['due', 'dateIcon']]) {
        if (!task[key]) continue
        const tag = element('span', task[key], meta)
        tag.className = key
        tag.prepend($(icon).content.cloneNode(true))
      }
    }
    const evidence = element('details', '', item)
    element('summary', 'Цитата из встречи', evidence)
    element('blockquote', '«' + task.quote + '»', evidence)
    const find = element('button', 'Найти в тексте', evidence)
    find.type = 'button'
    find.className = 'locate'
    find.onclick = () => locateQuote(task.quote)
  }
  state('result')
  $('announcement').textContent = 'Итоги готовы. Задач: ' + result.tasks.length
  $('outLabel').focus({ preventScroll: true })
  if (window.matchMedia('(max-width: 820px)').matches) $('output').scrollIntoView({ block: 'start' })
}

$('copy').onclick = async () => {
  const data = current
  const list = data.tasks.map((t, i) => (i + 1) + '. ' + [t.action, t.owner, t.due].filter(Boolean).join(' · '))
  const content = [
    (data.mode === 'local' ? 'Черновик без ИИ · ' : mode === 'demo' ? 'ДЕМО · ' : '') + 'Итоги встречи', data.summary, '',
    ...(list.length ? ['Задачи', ...list] : [$('none').textContent])
  ].join('\n')
  try {
    await navigator.clipboard.writeText(content)
    if (data !== current) return
    $('copy').querySelector('span').textContent = 'Скопировано'
    $('announcement').textContent = 'Итоги скопированы'
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { $('copy').querySelector('span').textContent = 'Копировать' }, 2300)
  } catch {
    if (data === current) window.prompt('Скопируйте итоги вручную', content)
  }
}

async function configure() {
  let gateway = false
  try {
    const response = await fetch('/api/summary', { signal: AbortSignal.timeout(8000) })
    const config = await response.json()
    mode = response.ok ? config.mode : 'offline'
    gateway = config.gateway
  } catch {
    mode = 'offline'
  }
  const demo = mode === 'demo'
  const ready = demo || mode === 'live'
  $('mode').dataset.state = ready ? mode : 'missing'
  $('mode').textContent = demo ? 'ДЕМО' : ready ? 'ИИ · OpenAI' : 'Нет подключения'
  if (demo) {
    $('hint').textContent = 'Вставьте свой текст для разбора по правилам или выберите готовый пример. ИИ отключён.'
    $('privacy').textContent = 'Свой текст обрабатывается только в браузере.'
    $('routing').textContent = 'Три примера показывают готовый результат. В вашем тексте браузер ищет решения и простые поручения вроде «Лена отправит договор до пятницы». Сложные формулировки и отмены он может пропустить.'
    source.placeholder = 'Вставьте расшифровку или нажмите «Пример»…'
  } else if (ready) {
    const route = gateway ? 'в OpenAI через Vercel AI Gateway' : 'в OpenAI'
    $('privacy').textContent = 'Текст передаётся ' + route + '. Используйте обезличенные данные.'
    $('routing').textContent = 'Сервер отправляет текст ' + route + '. Приложение не сохраняет встречи в базе. Используйте только разрешённые для передачи материалы.'
  } else {
    message(mode === 'missing' ? 'На сервере не настроен доступ к модели.' : 'Сервер недоступен. Попробуйте ещё раз.')
  }
  go.disabled = false
  return ready
}

$('editor').onsubmit = async event => {
  event.preventDefault()
  if (go.disabled) return
  toggleMenu(false)
  const text = source.value.trim()
  if (!text || source.value.length > limit) {
    source.setAttribute('aria-invalid', 'true')
    message(!text ? 'Вставьте текст встречи или выберите пример.' : 'Сократите текст до 12 000 знаков.')
    source.focus()
    return
  }
  if (mode !== 'demo' && mode !== 'live') {
    go.disabled = true
    if (await configure()) message('Связь восстановлена. Проверьте режим и нажмите «Подвести итоги».')
    return
  }
  if (mode === 'demo' && !examples.some(e => e.text === text)) {
    message()
    return render(localBrief(text))
  }
  message()
  state('busy')
  try {
    const response = await fetch('/api/summary', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, mode }), signal: AbortSignal.timeout(38000)
    })
    const data = await response.json()
    if (response.ok && data.mode === mode && Array.isArray(data.tasks)) return render(data)
    message(data.error || 'Не удалось обработать встречу. Попробуйте ещё раз.')
  } catch {
    message('Сервер не ответил. Текст сохранён на странице, можно повторить запрос.')
  }
  state('empty')
  $('goText').textContent = 'Повторить'
}

changed()
go.disabled = true
configure()
