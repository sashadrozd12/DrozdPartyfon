import {createClient,type SupportedStorage,type SupabaseClient} from '@supabase/supabase-js'
import {sessionStorageForAuth} from './sessionStorage.ts'
import type {Job} from './model'

// A separate anonymous transport never forwards the owner's bearer token.
let client:SupabaseClient|undefined
let storage:Promise<SupportedStorage|undefined>|undefined
let ticket='',profile=''
const storageKey='drozdpartyfon-guest'
const store=()=>storage??=sessionStorageForAuth()
export const guestProfile=()=>profile
export class GuestNetworkError extends Error {}
const reasons:Record<string,string>={
  expired:'Ссылка уже использована или отозвана.',
  taken:'Этот адрес уже используется.',
  invalid:'Проверьте почту и пароль.',
  limit:'Слишком много попыток. Повторите через минуту.',
  denied:'Сеанс завершён. Войдите снова.',
}
async function request<T>(op:string,args:Record<string,unknown>):Promise<T>{
  client??=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'partyfon-public'},
  })
  const {data,error}=await client.rpc('partyfon_guest',{op,args})
  if(error?.code==='40001')throw new Error('Работа уже изменилась. Обновите страницу.')
  if(error)throw new GuestNetworkError('Не удалось связаться с базой. Повторите попытку.')
  if(typeof data==='string'&&Object.hasOwn(reasons,data)){
    if(data==='denied'&&args.token===ticket)await forget()
    throw new Error(reasons[data])
  }
  return data as T
}
async function forget(){
  const old=ticket
  ticket='';profile=''
  const s=await store()
  if(await s?.getItem(storageKey)===old)await s?.removeItem(storageKey)
  window.dispatchEvent(new Event('partyfon-session-ended'))
}
export async function restoreGuest(){
  ticket=(await (await store())?.getItem(storageKey))||ticket
  if(!ticket)return null
  const result=await request<{id:string;jobs:Job[]}>('load',{token:ticket})
  profile=result.id
  return result.jobs
}
export async function guestLogin(email:string,password:string,invite?:string,name?:string){
  const res=await request<{id:string;token:string}>(invite?'register':'login',{email,password,invite,name})
  ticket=res.token
  profile=res.id
  await (await store())?.setItem(storageKey,ticket)
  return restoreGuest()
}
export async function guestLogout(){
  if(ticket)await request('logout',{token:ticket})
  await forget()
}
export function guestSave(jobs:Job[]){
  return request<Job[]>('save',{token:ticket,jobs})
}
export function monitorGuest(clear:()=>void){
  const id=profile
  const check=async()=>{
    if(document.hidden||profile!==id)return
    try{await request('check',{token:ticket})}catch{/* Revocation clears the session. A transient outage does not. */}
  }
  function changed(e:StorageEvent){
    if(e.key===storageKey&&e.newValue!==ticket){ticket='';profile='';clear()}
  }
  window.addEventListener('storage',changed)
  window.addEventListener('partyfon-session-ended',clear)
  document.addEventListener('visibilitychange',check)
  const timer=window.setInterval(check,15000)
  return ()=>{
    clearInterval(timer)
    window.removeEventListener('storage',changed)
    window.removeEventListener('partyfon-session-ended',clear)
    document.removeEventListener('visibilitychange',check)
  }
}
