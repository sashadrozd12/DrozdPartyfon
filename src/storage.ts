import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { milestones, type Job } from './model.ts'
import { validate } from './domain.ts'
import { minskNow } from './time.ts'
import { sessionStorageForAuth } from './sessionStorage.ts'
import {guestLogin,guestLogout,guestProfile,guestSave,GuestNetworkError,monitorGuest,restoreGuest} from './accounts.ts'

const url = import.meta.env?.VITE_SUPABASE_URL?.trim()
const key = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
// A partially configured production build must never silently open the demo.
export const configured = import.meta.env?.MODE === 'live' || Boolean(url || key)
let client: Promise<SupabaseClient> | undefined
let memory: Map<string, Job> | undefined

// Failure to download private data does not mean the user has signed out.
export class SessionLoadError extends Error {}

function database() {
  if (!url || !key) throw new Error('Проверьте настройки подключения к Supabase')
  return client ??= sessionStorageForAuth().then(storage => createClient(url, key, {
    auth: {
      storageKey: 'drozdpartyfon-auth',
      storage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  }))
}

export async function watchLogout(clear: () => void) {
  if(guestProfile())return monitorGuest(clear)
  const db = await database()
  const { data } = db.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') clear()
  })
  return () => data.subscription.unsubscribe()
}

async function load(db: SupabaseClient): Promise<Job[]> {
  // An empty collection and an RLS denial both return []. Check access first.
  const access = await db.rpc('partyfon_is_owner')
  if (access.error) throw new SessionLoadError('Не удалось проверить доступ к данным. Проверьте подключение.')
  if (access.data !== true) {
    await db.auth.signOut({ scope: 'local' })
    throw new Error('Этой учётной записи доступ закрыт')
  }
  const jobs: Job[] = []
  for (;;) {
    const { data, error } = await db.from('partyfon_jobs')
      .select('payload').order('id').range(jobs.length, jobs.length + 499)
    if (error) throw new SessionLoadError('Не удалось загрузить работы. Проверьте подключение.')
    jobs.push(...data.map(row => row.payload as Job))
    if (data.length < 500) return jobs
  }
}

export async function init(seed: Job[]): Promise<Job[] | null> {
  if (!configured) {
    memory ??= new Map(seed.map(job => [job.id, structuredClone(job)]))
    return structuredClone([...memory.values()])
  }
  const db = await database()
  const { data, error } = await db.auth.getSession()
  if (isAuthRetryableFetchError(error)) throw new SessionLoadError('Не удалось обновить сеанс. Проверьте подключение.')
  if (error) throw new Error('Не удалось проверить сеанс')
  if(data.session)return load(db)
  try{return await restoreGuest()}catch(e){
    if(e instanceof GuestNetworkError)throw new SessionLoadError(e.message)
    throw e
  }
}

export async function login(login: string, password: string,invite?:string,displayName?:string) {
  // Same login-to-email mapping as the shared Amestat authentication service.
  const name = login.trim().toLowerCase()
  if (!name || !password) throw new Error('Введите логин и пароль')
  if(invite||name.includes('@'))return guestLogin(name,password,invite,displayName)
  const email = name.replace(/[^a-z0-9._-]/g, '-') + '@amestat.invalid'
  const db = await database()
  const { error } = await db.auth.signInWithPassword({ email, password })
  if (error) throw new Error('Не удалось войти. Проверьте подключение, логин и пароль')
  return load(db)
}

function comparable(value: unknown): string {
  // Match jsonb equality, including re-ordered keys in nested time intervals.
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
  })
}

// In live mode the database appends the revision under the row lock.
function demoRevision(job: Job, current?: Job): Job {
  if (!current) return job
  const changes: Record<string,[unknown,unknown]> = {}
  for (const key of new Set([...Object.keys(current),...Object.keys(job)] as (keyof Job)[])) {
    if (['history','previousEarnings','paymentChange','originalPlan'].includes(key)) continue
    if (comparable(current[key]) !== comparable(job[key])) changes[key] = [current[key] ?? null,job[key] ?? null]
  }
  return Object.keys(changes).length
    ? {...job,history:[...current.history??[],{at:minskNow(),changes}]} : job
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
  if (comparable(current?.history) !== comparable(job.history)) {
    throw new Error('Работа уже изменилась. Обновите страницу.')
  }
}

export async function save(jobs: Job[]): Promise<Job[]> {
  if (!jobs.length) return []
  for (const job of jobs) {
    const issue = validate(job)
    if (issue) throw new Error(issue)
  }
  if (!configured) {
    if (!memory) throw new Error('Сначала загрузите работы')
    for (const job of jobs) checkUpdate(job, memory.get(job.id))
    const rows = jobs.map(job => demoRevision(job,memory!.get(job.id)))
    for (const job of rows) memory.set(job.id, structuredClone(job))
    return rows
  }
  if(guestProfile())return guestSave(jobs)
  // PostgREST performs the entire batch in a single transaction.
  const rows = jobs.map(job => ({ id: job.id, payload: job }))
  const db = await database()
  const { data, error } = await db.from('partyfon_jobs').upsert(rows, { onConflict: 'id' }).select('payload')
  if (error?.code === '40001') throw new Error('Работа уже изменилась. Обновите страницу.')
  if (error || data.length !== jobs.length) throw new Error('Не удалось сохранить изменения. Проверьте подключение и доступ')
  return data.map(row => row.payload as Job)
}

export async function logout(): Promise<void> {
  if (!configured) return
  if(guestProfile())return guestLogout()
  const db = await database()
  const { error } = await db.auth.signOut({ scope: 'local' })
  if (error) throw new Error('Не удалось завершить сеанс')
}

export type AdminData={
  members:{id:string;name:string;email:string;blocked:boolean;created_at:string}[]
  invites:{id:string;token:string|null;revoked:boolean;created_at:string;used_by:string|null}[]
}
export async function adminAction(op:string,args:Record<string,string|boolean>={}):Promise<AdminData>{
  if(!configured||guestProfile())throw new Error('Нет доступа')
  const db=await database()
  const {data,error}=await db.rpc('partyfon_admin',{op,args})
  if(error)throw new Error(error.code==='23505'?'Адрес уже используется.':'Не удалось выполнить действие. Проверьте подключение и доступ.')
  return data as AdminData
}
