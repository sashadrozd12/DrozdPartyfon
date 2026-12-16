import type { Job, Stamp } from './model.ts'

// crypto.randomUUID is unavailable on a phone previewing an HTTP LAN address.
export function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 15) | 64
  bytes[8] = (bytes[8]! & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

/** Match only values immediately following their own label. A blank date
 * must not take the next field's value, even in a flattened clipboard row. */
export function parseJob(raw = ''): Job {
  const text = raw.replace(/\r\n?/g, '\n').replace(/[\t\u00a0\u202f ]+/g, ' ')
  const value = (label: RegExp, body: RegExp) =>
    new RegExp('(?:^|\\s)(?:' + label.source + ')\\s*:?\\s*' + body.source, 'iu').exec(text)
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
    return input.split(/(?:^|\s)(?:Состояние|Статус|Бригада\s*\/\s*склад|Начало загрузки|Время доступа|Дата начала ивента|Время готовности|Адрес|Площадка|Описание)(?=\s|:|$)/iu)[0]?.trim() ?? ''
  }
  const description = line(/Описание/)
  const candidate = description.split(/\s+время\s|[.;]/iu)[0]?.trim() ?? ''
  // The start of a free-form description is only a suggestion for review.
  const venue = line(/(?:Название )?площадки|Площадка/) ||
    (candidate === description ? candidate.split(' ')[0] : candidate) || ''
  const crew = value(/(?:Количество|Число) сотрудников|Сотрудники|Бригада\s*\/\s*склад/,
    /(\d+)(?: *(?:чел\.?|человек|сотрудник[а-я]*))? *(?=\n|$|Долгосрочный прокат|Сухая аренда)/)?.[1] ?? ''

  return {
    id: uuid(), venue, address: line(/Адрес(?: площадки)?/), crew,
    load: stamp(/Начало загрузки на складе/),
    setup: stamp(/Старт монтажа(?:\s*\(бронь\))?/),
    ready: stamp(/Время готовности/),
    start: stamp(/Дата начала ивента/),
    end: stamp(/Дата окончания ивента/),
    warehouse: stamp(/Прибытие на склад/),
    mass: amount(/Масса *,? *кг/),
    power: amount(/Мощность *,? *Вт/),
    volume: amount(/Объ[её]м *,? *(?:м\.? *куб\.?|м³|м3)/),
    note: '', earnings: '', participation: 'both', assembly: [], confirmed: false,
  }
}
