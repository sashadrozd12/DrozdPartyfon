import type { Job, StaffMember, Stamp } from './model.ts'
import {milestones} from './model.ts'
import {floorTime} from './domain.ts'

// crypto.randomUUID is unavailable on a phone previewing an HTTP LAN address.
export function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 15) | 64
  bytes[8] = (bytes[8]! & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

const staffHeader = /(?:^|\s)Сотрудник\s+Telegram\s+Роль\s+Грейд\s+Функция(?:\s+Задачи\s+Проверено\s+Бригадир\s+Водитель\s+Примечание)?(?=\s|$)/iu
const role = /^(?:Техник|Хелпер|Хэлпер|Видеоинженер|Звукорежисс[её]р|Художник по свету|DJ|Диджей|Водитель)$/iu
const grade = /^(?:-|—|\d+(?:[.,]\d+)?)$/u
const task = /^(?:монтаж(?:\s*\/\s*демонтаж)?|демонтаж|погрузочно-разгрузочные работы|звукотехник|слежка за звуком|дежурный)$/iu
const clean = (cell: string) => cell.trim().replace(/\s+/gu, ' ')
function nickname(value: string) {
  const nick = value.replace(/^(?:(?:https?:\/\/)?t\.me\/|@)/iu, '').replace(/\/$/u, '')
  return /^[\p{L}\d_]+$/u.test(nick) && /\p{L}/u.test(nick) ? nick : ''
}

export function parseStaff(raw: string) {
  const table = raw.split(staffHeader, 2)[1] ?? raw
  const staff: StaffMember[] = []
  function record(name: string, nick: string, role: string, level = '', task = '') {
    staff.push({
      name, nickname: nickname(nick), role,
      grade: /^\d/u.test(level) && grade.test(level) ? level : '',
      task: task === '-' ? '' : task,
    })
  }
  // When copied as one cell per line, empty columns disappear. Anchor each
  // position to its role. Trailing notes must not become the next name.
  const cells: string[] = []
  function readColumn() {
    let first = 0
    for (let i = 0; i < cells.length; i++) {
      const position = cells[i]
      if (!role.test(position) || position.toLowerCase() === cells[i+1]?.toLowerCase()) continue
      const fields = cells.slice(first, i).filter(s => !/^(?:согласован|проверено|бригадир)$/iu.test(s)
        && !grade.test(s) && !task.test(s) && !/^(?:\+?\d[\s()\d-]+|[^ ]+@[^ ]+)$/u.test(s))
      const last = fields.at(-1) ?? ''
      const nick = fields.length > 1 || /^(?:@|(?:https?:\/\/)?t\.me\/)/iu.test(last) ? nickname(last) : ''
      const name = nick ? fields.at(-2) ?? '' : last
      first = i + 1
      const level = grade.test(cells[first]) ? cells[first++] : ''
      const assignment = task.test(cells[first]) ? cells[first++] : ''
      record(name, nick, position, level, assignment)
    }
    cells.length = 0
  }
  for (const line of table.split(/\r\n?|\n/u)) {
    const row = line.split('\t').map(clean)
    if (row.length >= 3 && role.test(row[2])) {
      readColumn()
      record(row[0], row[1], row[2], row[3], row[4])
    } else {
      cells.push(...row.filter(Boolean))
    }
  }
  readColumn()
  return {crew: staff.length ? String(staff.length) : '', staff}
}

/** Match only values immediately following their own label. A blank date
 * must not take the next field's value, even in a flattened clipboard row. */
export function parseJob(raw = '', suggestVenue = true): Job {
  const [form, table = ''] = raw.replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f]/g, ' ').split(staffHeader, 2)
  const people = parseStaff(table)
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
    return input.split(/(?:^|\s)(?:Состояние|Статус|Бригада\s*\/\s*склад|Долгосрочный прокат|Сухая аренда|Начало загрузки|Старт монтажа|Время доступа|Дата (?:начала|окончания) ивента|Время готовности|Прибытие на склад|Масса *,? *кг|Мощность *,? *Вт|Объ[её]м *,? *м|Адрес|Название площадки|Координаты площадки|Технический менеджер|Менеджер проекта|Количество сотрудников|Описание|Клиент|Контактное лицо|Телефон|Кладовщик|Ремонт единиц)(?=\s|:|\.|³|3|$)/iu)[0]?.trim() ?? ''
  }
  const candidate = description.split(/\s+время\s|[.;\n]/iu)[0]?.trim() ?? ''
  // The start of a free-form description is only a suggestion for review.
  const venue = line(/Название площадки/) || line(/Площадка/) ||
    (suggestVenue ? (candidate === description ? candidate.split(' ')[0] : candidate) : '') || ''
  const crew = people.crew || value(/(?:Количество|Число) сотрудников|Сотрудники|Бригада\s*\/\s*склад/,
    /(\d+)(?: *(?:чел\.?|человек|сотрудник[а-я]*))? *(?=\n|$|Долгосрочный прокат|Сухая аренда)/)?.[1] || ''

  return {
    id: uuid(), venue, address: line(/Адрес площадки/) || line(/Адрес(?! площадки)/), crew, description,
    ...(people.staff.length && {staff:people.staff}),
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

export function importJob(raw:string,suggestVenue=true){
  const job=parseJob(raw,suggestVenue)
  job.crmPlan=Object.fromEntries(milestones.map(k=>[k,job[k]])) as Job['crmPlan']
  for(const key of milestones)job[key]=floorTime(job[key])
  return job
}

/** Update each named person once; repeated anonymous positions keep their count. */
export function mergeStaff(existing: StaffMember[], incoming: StaffMember[]): StaffMember[] {
  const result = existing.map(person => ({...person}))
  const available = new Set(existing.map((_,i) => i))
  const same = (a: string,b: string) => a.trim().toLocaleLowerCase('ru') === b.trim().toLocaleLowerCase('ru')
  for (const person of incoming) {
    const index = [...available].find(i => {
      const other = existing[i]
      if (person.nickname && other.nickname) return same(person.nickname,other.nickname)
      if (person.name && !role.test(person.name) && same(person.name,other.name)) return true
      return Object.keys(person).every(k => person[k as keyof StaffMember] === other[k as keyof StaffMember])
    })
    if (index === undefined) result.push({...person})
    else {
      available.delete(index)
      result[index] = {...existing[index],...Object.fromEntries(Object.entries(person).filter(([,v])=>v !== ''))}
    }
  }
  return result
}

/** Only explicitly supplied, nonempty CRM fields can replace existing values. */
export function supplementJob(job: Job, raw: string): Partial<Job> {
  const incoming = importJob(raw,false)
  const patch: Partial<Job> = {}
  const fields = ['venue','address','description','mass','power','volume','load','setup','ready','start','end','warehouse'] as const
  for (const key of fields) {
    if (incoming[key] && incoming[key] !== job[key]) patch[key] = incoming[key]
  }
  const people = incoming.staff ?? (!fields.some(k => incoming[k]) ? parseStaff(raw).staff : [])
  if (people.length) {
    const staff = mergeStaff(job.staff ?? [],people)
    if (JSON.stringify(staff) !== JSON.stringify(job.staff)) patch.staff = staff
    if (String(staff.length) !== job.crew) patch.crew = String(staff.length)
  } else if (incoming.crew && !job.staff?.length && incoming.crew !== job.crew) patch.crew = incoming.crew
  if (job.assembly.length && (patch.load || patch.ready || (!job.load && patch.setup))) {
    patch.assembly = [{...job.assembly[0],
      ...((patch.load || (!job.load && patch.setup)) && {start:patch.load || patch.setup!}),
      ...(patch.ready && {end:patch.ready}),
    },...job.assembly.slice(1)]
  }
  if (job.duty) {
    const duty = {...job.duty}
    for (const key of ['start','end'] as const) {
      if (patch[key] && (!duty[key] || duty[key] === job[key])) duty[key] = patch[key]!
    }
    if (duty.start !== job.duty.start || duty.end !== job.duty.end) patch.duty = duty
  }
  if (patch.end && job.teardown?.start === job.end) patch.teardown = {...job.teardown,start:patch.end}
  return patch
}
