import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { milestones, type Job } from './model.ts'
import { validate } from './domain.ts'

const url = import.meta.env?.VITE_SUPABASE_URL?.trim()
const key = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
// A partially configured production build must never silently open the demo.
export const configured = import.meta.env?.MODE === 'live' || Boolean(url || key)
let client: SupabaseClient | undefined
let memory: Map<string, Job> | undefined

function database() {
  if (!url || !key) throw new Error('Проверьте настройки подключения к Supabase')
  return client ??= createClient(url, key, {
    auth: { storageKey: 'drozdpartyfon-auth', detectSessionInUrl: false },
  })
}

async function load(): Promise<Job[]> {
  const db = database()
  // An empty collection and an RLS denial both return []. Check access first.
  const access = await db.rpc('partyfon_is_owner')
  if (access.error) throw new Error('Не удалось проверить доступ к данным')
  if (access.data !== true) {
    await db.auth.signOut({ scope: 'local' })
    throw new Error('Этой учётной записи доступ закрыт')
  }
  const jobs: Job[] = []
  for (;;) {
    const { data, error } = await db.from('partyfon_jobs')
      .select('payload').order('id').range(jobs.length, jobs.length + 499)
    if (error) throw new Error('Не удалось загрузить работы')
    jobs.push(...data.map(row => row.payload as Job))
    if (data.length < 500) return jobs
  }
}

export async function init(seed: Job[]): Promise<Job[] | null> {
  if (!configured) {
    memory ??= new Map(seed.map(job => [job.id, structuredClone(job)]))
    return structuredClone([...memory.values()])
  }
  const { data, error } = await database().auth.getSession()
  if (error) throw new Error('Не удалось проверить сеанс')
  return data.session ? load() : null
}

export async function login(login: string, password: string): Promise<Job[]> {
  // Same login-to-email mapping as the shared Amestat authentication service.
  const name = login.trim().toLowerCase()
  if (!name || !password) throw new Error('Введите логин и пароль')
  const email = name.includes('@') ? name : name.replace(/[^a-z0-9._-]/g, '-') + '@amestat.invalid'
  const { error } = await database().auth.signInWithPassword({ email, password })
  if (error) throw new Error('Не удалось войти. Проверьте подключение, логин и пароль')
  return load()
}

function comparable(value: unknown): string {
  // Match jsonb equality, including re-ordered keys in nested time intervals.
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
  })
}

function lockedFields(job: Job): string {
  const { paidOn, paymentChange, earnings, previousEarnings, originalPlan, ...work } = job
  return comparable(work)
}

function checkUpdate(job: Job, current?: Job) {
  const source = current ?? job
  const initial = current?.originalPlan ?? Object.fromEntries(milestones.map(k => [k, source[k]]))
  // Legacy payment-only updates can omit the snapshot until first capture.
  const capture = !current || current.originalPlan || job.originalPlan ||
    milestones.some(k => current[k] !== job[k])
  if (capture && comparable(job.originalPlan) !== comparable(initial)) {
    throw new Error('Исходное расписание нельзя изменить')
  }
  const previous = current && job.earnings !== current.earnings
    ? current.earnings : current?.previousEarnings
  if (job.previousEarnings !== previous) {
    throw new Error('Предыдущая сумма не совпадает с сохранённой')
  }
  if (current?.confirmed && lockedFields(job) !== lockedFields(current)) {
    throw new Error('Завершённую работу нельзя редактировать')
  }
}

export async function save(jobs: Job[]): Promise<void> {
  if (!jobs.length) return
  for (const job of jobs) {
    const issue = validate(job)
    if (issue) throw new Error(issue)
  }
  if (!configured) {
    if (!memory) throw new Error('Сначала загрузите работы')
    for (const job of jobs) checkUpdate(job, memory.get(job.id))
    for (const job of jobs) memory.set(job.id, structuredClone(job))
    return
  }
  // PostgREST performs the entire batch in a single transaction.
  const rows = jobs.map(job => ({ id: job.id, payload: job }))
  const { error } = await database().from('partyfon_jobs').upsert(rows, { onConflict: 'id' })
  if (error) throw new Error('Не удалось сохранить изменения. Проверьте подключение и доступ')
}

export async function logout(): Promise<void> {
  if (!configured) return
  const { error } = await database().auth.signOut({ scope: 'local' })
  if (error) throw new Error('Не удалось завершить сеанс')
}
