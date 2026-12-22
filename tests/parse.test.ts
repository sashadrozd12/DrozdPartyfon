import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeStaff, parseJob, parseStaff, supplementJob } from '../src/parse.ts'

const example = `Описание\t\t
Павильон Север время готвоности уточняется. 45 мин. 21:00 конец, 22:00 начало демонтажа.
Состояние\t
Не выдан
Статус   Загрузка в ТС завершена
Бригада/склад
Долгосрочный прокат
Время доступа на площадку
Начало загрузки на складе\t\t

03.05.2031 08:15
Старт монтажа (бронь)   03.05.2031 9:40
Время готовности\n04.05.2031 01:15
Дата начала ивента: 04.05.2031 16:00
Дата окончания ивента 04.05.2031 21:00
Прибытие на склад 04.05.2031 23:59
Масса, кг   2 345,07
Мощность, ВТ\n35\u00a0080,00
Объём, м. куб. 30,1234`

test('parses a pasted clipboard block without losing minutes or decimals', () => {
  for (const raw of [example, example.replaceAll('\n', '\r\n'), example.replace(/\s+/g,' ')]) {
    const job = parseJob(raw)
    assert.equal(job.venue, 'Павильон Север')
    assert.equal(job.address, '')
    assert.equal(job.load, '2031-05-03T08:15')
    assert.equal(job.setup, '2031-05-03T09:40')
    assert.equal(job.ready, '2031-05-04T01:15')
    assert.equal(job.start, '2031-05-04T16:00')
    assert.equal(job.end, '2031-05-04T21:00')
    assert.equal(job.warehouse, '2031-05-04T23:59')
    assert.deepEqual([job.mass, job.power, job.volume, job.crew], ['2345,07', '35080,00', '30,1234', ''])
    assert.equal(job.confirmed, false)
    assert.equal(job.note, '')
    assert.equal(job.teardown, undefined)
    assert.deepEqual(job.assembly, [])
  }
})

test('does not infer missing dates, staff, unload or duty from equipment and notes', () => {
  const job = parseJob('Описание\nЗал 2. 6 приборов\nБригада/склад\n5-я смена\nСтарт монтажа\nВремя готовности 30.02.2031 00:00\nДата начала ивента 01.03.2031 00:00')
  assert.equal(job.ready, '')
  assert.equal(job.setup, '')
  assert.equal(job.start, '2031-03-01T00:00')
  assert.equal(job.crew, '')
  assert.equal(job.duty, undefined)
})

test('explicit venue, address and headcount override free text', () => {
  const job = parseJob('Площадка: Летний зал\nАдрес: Лесная 2\nКоличество сотрудников: 12\nОписание\n4 монитора')
  assert.equal(job.venue, 'Летний зал')
  assert.equal(job.crew, '12')
  assert.equal(job.address, 'Лесная 2')
  assert.notEqual(job.id, parseJob().id)
})

const staff = ['Сотрудник', 'Telegram', 'Роль', 'Грейд', 'Функция', 'Задачи',
  'Проверено', 'Бригадир', 'Водитель', 'Примечание']
const order = [
  'Описание', 'Адрес: см. документы. Площадка: под вопросом.',
  'Время готовности 16.09.2033 17:20 уточнить.', 'Состояние', 'Бронь',
  'Бригада/склад', '3', 'Начало загрузки на складе', 'Старт монтажа (бронь)',
  '16.09.2033 13:00', 'Время готовности', '16.09.2033 18:30', 'Дата начала ивента',
  'Дата окончания ивента', '17.09.2033 01:00', 'Прибытие на склад', '16.09.2033 23:59',
  'Название площадки', 'Лаборатория / Studio', 'Адрес площадки', 'ул. Условная, 1, "Лаборатория"',
  'Координаты площадки', 'Технический менеджер', 'ТЗ (ЦУ)', 'Служебное примечание',
]

test('keeps multiline description separate from structured fields, staff and personal notes', () => {
  for (const sep of ['\r\n', '\t\t\n', ' ']) {
    const job = parseJob(order.join(sep))
    assert.equal(job.description, order.slice(1, 3).join(sep === ' ' ? ' ' : '\n'))
    assert.equal(job.venue, 'Лаборатория / Studio')
    assert.equal(job.address, 'ул. Условная, 1, "Лаборатория"')
    assert.equal(job.load, '')
    assert.equal(job.start, '')
    assert.equal(job.ready, '2033-09-16T18:30')
    assert.equal(job.end, '2033-09-17T01:00')
    assert.equal(job.warehouse, '2033-09-16T23:59')
    assert.equal(job.note, '')
  }
  assert.equal(parseJob('Адрес площадки\nКоординаты площадки\nТехнический менеджер').address, '')
})

test('staff rows outrank warehouse number, including unassigned and helper positions', () => {
  const rows = [
    staff,
    ['Первый', 'aaa', 'DJ', '-'],
    ['Второй', '', 'Художник по свету', '-'],
    ['Третий', 'bbb', 'Звукорежиссер', '', 'звукотехник'],
    ['Четвёртый', '@test_one', 'Техник', '1,5', 'монтаж', 'Дежурный'],
    ['Пятый', 'https://t.me/TEST_TWO', 'Техник', '1.5', 'демонтаж'],
    ['Шестой', 'test_three', 'Техник', '2', 'монтаж/демонтаж'],
    ['техник', '', 'Техник', '', 'монтаж/демонтаж'],
    ['Помощники', '', 'Хэлпер', '', 'Погрузочно-разгрузочные работы'],
  ]
  for (const sep of ['\n', '\t']) {
    const raw = order.join('\n') + '\n' + rows.map(row => row.join(sep)).join('\r\n')
    const job = parseJob(raw)
    assert.equal(job.crew, '8')
    assert.equal(job.participation, 'both')
    assert.equal(job.duty, undefined)
    assert.doesNotMatch(JSON.stringify(job), /Служебное|Дежурный|https?:/iu)
    assert.deepEqual(job.staff, [
      {name:'Первый', nickname:'aaa', role:'DJ', grade:'', task:''},
      {name:'Второй', nickname:'', role:'Художник по свету', grade:'', task:''},
      {name:'Третий', nickname:'bbb', role:'Звукорежиссер', grade:'', task:'звукотехник'},
      {name:'Четвёртый', nickname:'test_one', role:'Техник', grade:'1,5', task:'монтаж'},
      {name:'Пятый', nickname:'TEST_TWO', role:'Техник', grade:'1.5', task:'демонтаж'},
      {name:'Шестой', nickname:'test_three', role:'Техник', grade:'2', task:'монтаж/демонтаж'},
      {name:'техник', nickname:'', role:'Техник', grade:'', task:'монтаж/демонтаж'},
      {name:'Помощники', nickname:'', role:'Хэлпер', grade:'', task:'Погрузочно-разгрузочные работы'},
    ])
    const body = rows.slice(1).map(row => row.join(sep)).join('\r\n')
    for (const text of [body, staff.join(sep) + '\r\n' + body, 'Техник\n' + raw]) {
      assert.deepEqual(parseStaff(text), {crew:'8',staff:job.staff})
    }
  }
})

test('new jobs default to both stages regardless of the staff tasks', () => {
  assert.equal(parseJob().participation, 'both')
  for (const task of ['монтаж', 'демонтаж', 'монтаж/демонтаж', 'Дежурный', '']) {
    const table = staff.join('\t') + '\r\nПервый\t@sample\tТехник\t1.5\t' + task
    assert.deepEqual(parseStaff(table), {crew:'1',staff:[{name:'Первый',nickname:'sample',role:'Техник',grade:'1.5',task}]})
    assert.equal(parseJob(table).participation, 'both')
    assert.equal(parseJob(table).duty, undefined)
  }
})

test('blank or unrecognized staff tables do not supply a crew count', () => {
  for (const raw of ['', 'Неизвестный формат', staff.join('\r\n'), 'DJ\n' + staff.join('\t')]) {
    assert.deepEqual(parseStaff(raw), {crew:'',staff:[]})
  }
  assert.equal(parseStaff('Первый\rХудожник\u00a0по\u202fсвету').crew, '1')
  assert.equal(parseJob('Описание\nТехник\nСостояние\nБронь').crew, '')
})

test('mixed clipboard rows retain only staff fields and omit customer and task notes', () => {
  const raw = ['Название площадки','Зал','Клиент','Контакт заказчика','Телефон','000000000',
    staff.join('\t'),'Одно Имя\t@worker_1\tТехник\t1.5\tподключение\tНе сохранять',
    'Второй','https://t.me/worker_2/','Видеоинженер','слежка за звуком','согласован',
    'Третий','СГ12345','Техник','2,5','монтаж/демонтаж','Дежурный',
    'Четвёртый','DJ','-'].join('\n')
  const job = parseJob(raw)
  assert.equal(job.crew,'4')
  assert.deepEqual(job.staff, [
    {name:'Одно Имя',nickname:'worker_1',role:'Техник',grade:'1.5',task:'подключение'},
    {name:'Второй',nickname:'worker_2',role:'Видеоинженер',grade:'',task:'слежка за звуком'},
    {name:'Третий',nickname:'СГ12345',role:'Техник',grade:'2,5',task:'монтаж/демонтаж'},
    {name:'Четвёртый',nickname:'',role:'DJ',grade:'',task:''},
  ])
  assert.doesNotMatch(JSON.stringify(job), /Не сохранять|Контакт заказчика|000000000|согласован|Дежурный/u)
})

test('supplement changes only supplied fields and preserves payment, identity, plan and participation', () => {
  const job = {...parseJob(example),confirmed:true,paidOn:'2031-06-01',earnings:'120',projectValue:'Высокий',
    participation:'setup' as const,note:'Личная заметка',driver:true,originalPlan:{load:'',setup:'',ready:'',start:'',end:'',warehouse:''}}
  const before = structuredClone(job)
  const patch = supplementJob(job,'Описание\nДополнительный экран\nСостояние\nБронь\nАдрес площадки\nНовая улица, 4\nВремя готовности\n\nМасса, кг\n3 500,50')
  assert.deepEqual(patch,{description:'Дополнительный экран',address:'Новая улица, 4',mass:'3500,50'})
  assert.deepEqual(job,before)
  const updated = {...job,...patch}
  for (const key of ['id','venue','ready','confirmed','paidOn','earnings','projectValue','participation','driver','note','originalPlan'] as const)
    assert.deepEqual(updated[key],job[key])
  assert.deepEqual(supplementJob(job,'Нераспознанный текст'),{})
  assert.deepEqual(supplementJob(job,''),{})
})

test('supplement updates linked visible intervals without losing additional shifts or actual unload', () => {
  const base = parseJob(example)
  const extra = {start:'2031-05-04T10:00',end:'2031-05-04T11:00'}
  const job = {...base,assembly:[{start:base.load,end:base.ready},extra],
    teardown:{start:base.end,end:'2031-05-05T05:30'},duty:{start:base.start,end:base.end}}
  const patch = supplementJob(job,'Начало загрузки на складе 03.05.2031 08:00\nВремя готовности 04.05.2031 02:00\nДата окончания ивента 04.05.2031 22:00')
  assert.deepEqual(patch.assembly,[{start:'2031-05-03T08:00',end:'2031-05-04T02:00'},extra])
  assert.deepEqual(patch.teardown,{start:'2031-05-04T22:00',end:job.teardown.end})
  assert.deepEqual(patch.duty,{start:base.start,end:'2031-05-04T22:00'})
  const independent = {...job,duty:{start:'2031-05-04T17:00',end:'2031-05-04T20:00'},teardown:{start:'2031-05-04T22:30',end:job.teardown.end}}
  const next = supplementJob(independent,'Дата окончания ивента 04.05.2031 22:00')
  assert.equal(next.teardown,undefined)
  assert.equal(next.duty,undefined)
})

test('empty venue and address never swallow the next CRM heading in a supplement', () => {
  const job = parseJob(example)
  for (const heading of ['Старт монтажа (бронь)','Дата окончания ивента','Прибытие на склад',
    'Масса, кг','Мощность, ВТ','Объем, м. куб.','Сухая аренда','Клиент','Телефон']) {
    for (const field of ['Название площадки','Адрес площадки']) {
      const patch = supplementJob(job,field+'\n\n'+heading+'\n03.05.2031 09:00')
      assert.equal(patch.venue,undefined,field+' / '+heading)
      assert.equal(patch.address,undefined,field+' / '+heading)
    }
  }
})

test('staff supplement updates grades and tasks, retains omitted people and avoids duplicates on repeat', () => {
  const existing = parseStaff('Первый\t@sample_one\tТехник\t1,5\tмонтаж\nВторой\t@sample_two\tDJ').staff
  const job = {...parseJob(),staff:existing,crew:'2',participation:'teardown' as const}
  const text = 'Первый\t@SAMPLE_ONE\tТехник\t2\tмонтаж/демонтаж\nТретий\t@sample_three\tВидеоинженер'
  const patch = supplementJob(job,text)
  assert.equal(patch.crew,'3')
  assert.equal(patch.staff?.[0].grade,'2')
  assert.equal(patch.staff?.[0].task,'монтаж/демонтаж')
  assert.deepEqual(patch.staff?.[1],existing[1])
  assert.equal(patch.participation,undefined)
  assert.deepEqual(supplementJob({...job,...patch},text),{})
  const anonymous = parseStaff('техник\t\tТехник\t\tмонтаж\nтехник\t\tТехник\t\tмонтаж').staff
  assert.equal(mergeStaff(anonymous,anonymous).length,2)
  assert.equal(mergeStaff(anonymous,[...anonymous,anonymous[0]]).length,3)
  assert.equal(mergeStaff(existing,parseStaff('Первый\t@sample_one\tТехник').staff)[0].grade,'1,5')
})
