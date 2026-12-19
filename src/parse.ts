import type { Job, Stamp } from './model.ts'

// crypto.randomUUID is unavailable on a phone previewing an HTTP LAN address.
export function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 15) | 64
  bytes[8] = (bytes[8]! & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

const staffHeader = /(?:^|\s)Сотрудник\s+Telegram\s+Роль\s+Грейд\s+Функция\s+Задачи\s+Проверено\s+Бригадир\s+Водитель\s+Примечание(?=\s|$)/iu
const role = /^(?:Техник|Хелпер|Хэлпер|Видеоинженер|Звукорежисс[её]р|Художник по свету|DJ|Диджей|Водитель)$/iu
const handle = (input: string) => input.trim().toLowerCase().replace(/^(?:https?:\/\/)?t\.me\/|^@/u, '').replace(/\/$/u, '')

// The CRM copies the table either as rows with tabs or as a column of cells
// without empty fields. A role identifies a row even if it has no handle.
function staff(table: string, ownerHandle: string) {
  const cells = table.split(/[\n\t]/u).map(cell => cell.trim()).filter(Boolean)
  const owner = handle(ownerHandle)
  let count = 0
  let participation: Job['participation'] = 'both'
  cells.forEach((cell, index) => {
    if (!role.test(cell)) return
    // An unassigned position can have its role repeated in the name column.
    if (cell.toLowerCase() === cells[index + 1]?.toLowerCase()) return
    count++
    if (!owner || index === 0 || handle(cells[index - 1]) !== owner) return
    const grade = cells[index + 1] ?? ''
    const task = /^(-|\d+(?:[.,]\d+)?)$/u.test(grade) ? cells[index + 2] : grade
    if (/^монтаж$/iu.test(task)) participation = 'setup'
    if (/^демонтаж$/iu.test(task)) participation = 'teardown'
  })
  return { crew: count ? String(count) : '', participation }
}

/** Match only values immediately following their own label. A blank date
 * must not take the next field's value, even in a flattened clipboard row. */
export function parseJob(raw = '', ownerHandle = ''): Job {
  const [form, table = ''] = raw.replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f]/g, ' ').split(staffHeader, 2)
  const people = staff(table, ownerHandle)
  const order = form.replace(/[\t ]+/g, ' ').replace(/ *\n */g, '\n')
    .split(/(?:^|\s)(?:ТЗ \(ЦУ\)|Вложения)(?=\s|:|$)/iu, 1)[0]
  const heading = /(?:^|\s)Описание(?=\s|:|$)\s*:?/iu.exec(order)
  const details = heading ? order.slice(heading.index + heading[0].length) : ''
  const state = details.search(/(?:^|\s)Состояние(?=\s|:|$)/iu)
  // Free-form notes can mention the same labels as the structured fields.
  // Prefer the end of the description in a full CRM export.
  const boundary = state >= 0 ? state : details.search(/(?:^|\s)(?:Статус|Бригада\s*\/\s*склад|Время доступа|Начало загрузки|Старт монтажа|Время готовности|Дата (?:начала|окончания) ивента|Прибытие на склад|Масса,? кг|Мощность,? Вт|Объ[её]м,? м[³3.]?|Название площадки|Адрес площадки|Площадка:|Адрес:)(?=\s|:|$)/iu)
  const end = boundary < 0 ? details.length : boundary
  const description = details.slice(0, end).trim()
  const text = heading ? order.slice(0, heading.index) + '\n' + details.slice(end) : order
  const value = (label: RegExp, body: RegExp) =>
    new RegExp('(?:^|\\s)(?:' + label.source + ')(?=\\s|:)\\s*:?\\s*' + body.source, 'iu').exec(text)
  function stamp(label: RegExp): Stamp {
    const match = value(label, /(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}):(\d{2})(?!\d)/)
    if (!match) return ''
    const [, d, m, y, h, min] = match
    const result = `${y}-${m}-${d}T${h!.padStart(2, '0')}:${min}`
    const date = new Date(result + 'Z')
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 16) === result ? result : ''
  }
  const amount = (label: RegExp) =>
    value(label, /(\d+(?: \d{3})*(?:[.,]\d+)?)(?!\d)/)?.[1]?.replaceAll(' ', '').replace('.', ',') ?? ''

  const line = (label: RegExp) => {
    const input = value(label, /([^\n]+)/)?.[1] ?? ''
    return input.split(/(?:^|\s)(?:Состояние|Статус|Бригада\s*\/\s*склад|Начало загрузки|Время доступа|Дата начала ивента|Время готовности|Адрес|Название площадки|Координаты площадки|Технический менеджер|Менеджер проекта|Количество сотрудников|Описание)(?=\s|:|$)/iu)[0]?.trim() ?? ''
  }
  const candidate = description.split(/\s+время\s|[.;\n]/iu)[0]?.trim() ?? ''
  // The start of a free-form description is only a suggestion for review.
  const venue = line(/Название площадки/) || line(/Площадка/) ||
    (candidate === description ? candidate.split(' ')[0] : candidate) || ''
  const crew = people.crew || value(/(?:Количество|Число) сотрудников|Сотрудники|Бригада\s*\/\s*склад/,
    /(\d+)(?: *(?:чел\.?|человек|сотрудник[а-я]*))? *(?=\n|$|Долгосрочный прокат|Сухая аренда)/)?.[1] || ''

  return {
    id: uuid(), venue, address: line(/Адрес площадки/) || line(/Адрес(?! площадки)/), crew, description,
    load: stamp(/Начало загрузки на складе/),
    setup: stamp(/Старт монтажа(?:\s*\(бронь\))?/),
    ready: stamp(/Время готовности/),
    start: stamp(/Дата начала ивента/),
    end: stamp(/Дата окончания ивента/),
    warehouse: stamp(/Прибытие на склад/),
    mass: amount(/Масса *,? *кг/),
    power: amount(/Мощность *,? *Вт/),
    volume: amount(/Объ[её]м *,? *(?:м\.? *куб\.?|м³|м3)/),
    note: '', earnings: '', participation: people.participation, assembly: [], confirmed: false,
  }
}
