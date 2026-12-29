import {useEffect,useRef,useState, type FormEvent} from 'react'
import {createRoot} from 'react-dom/client'
import {AudioLines,BookOpen,BriefcaseBusiness,CalendarRange,Check,Ellipsis,LogOut,Plus,Settings2,Wallet,X} from 'lucide-react'
import '@fontsource-variable/manrope'
import './app.css'
import Calendar from './Calendar'
import Ledger from './Ledger'
import Editor from './Editor'
import Settings,{restoreSettings} from './Settings'
import {preferenceKey,selectProfile} from './preferences'
import {guestProfile} from './accounts'
import Admin from './Admin'
import {init,login,logout,save,configured,SessionLoadError,watchLogout} from './storage'
import {minskToday} from './time'
import {withHistory} from './domain'
import {calendarPlan} from './timeline'
import type {Job} from './model'

restoreSettings()
const root=document.documentElement
const manualTurnsCookie=()=>preferenceKey('partyfon_manual_turns')

function readManualTurns(){
  try{
    const cookie=document.cookie.split(';').map(part=>part.trim()).find(part=>part.startsWith(`${manualTurnsCookie()}=`))
    const value=cookie?.slice(manualTurnsCookie().length+1)??''
    return /^[0-3]$/.test(value)?Number(value):0
  }catch{
    return 0
  }
}

// Freeze the layout orientation during text entry. The on-screen keyboard
// may reduce the visual viewport to a fraction of the actual screen.
let autoTurn=0,manualTurns=readManualTurns()
function fit(){
  const vv=window.visualViewport
  const w=Math.round(vv?.width??innerWidth),h=Math.round(vv?.height??innerHeight)
  if(vv && vv.scale!==1)return
  const typing=document.activeElement?.matches('input,textarea')
  if(!typing)autoTurn=matchMedia('(pointer:coarse)').matches&&innerHeight>innerWidth?1:0
  const turn=(autoTurn+manualTurns)%4
  const rotated=turn%2===1
  root.dataset.angle=String(turn*90)
  root.style.setProperty('--angle',turn*90+'deg')
  root.dataset.rotated=String(rotated)
  root.style.setProperty('--width',(rotated?h:w)+'px')
  root.style.setProperty('--height',(rotated?w:h)+'px')
  root.style.setProperty('--x',(vv?.offsetLeft??0)+([1,2].includes(turn)?w:0)+'px')
  root.style.setProperty('--y',(vv?.offsetTop??0)+(turn>=2?h:0)+'px')
}
function rotate(){
  manualTurns=(manualTurns+1)%4
  fit()
  try{
    const path=new URL('.',window.location.href).pathname
    document.cookie=`${manualTurnsCookie()}=${manualTurns}; Max-Age=31536000; Path=${path}; SameSite=Lax`
  }catch{
    // The rotation still applies for this visit when cookies are unavailable.
  }
}
function restoreProfile(id=''){
  selectProfile(id)
  restoreSettings()
  manualTurns=readManualTurns()
  fit()
}
fit()
window.addEventListener('resize',fit)
window.visualViewport?.addEventListener('resize',fit)
window.visualViewport?.addEventListener('scroll',fit)
window.addEventListener('focusout',()=>requestAnimationFrame(fit))
function Logo(){return <span className="brand"><i><AudioLines strokeWidth={2.6}/></i><b>Drozd<span>Partyfon</span></b></span>}

type Page='calendar'|'ledger'
type Dialog='tutorial'|'settings'|'admin'
type Popup='menu'|Dialog|null
type Route={page:Page;id?:string;dialog?:Dialog}
function recordRoute(route:Route,replace=false){
  // Keep the Pages URL stable. Only the record key goes into browser history.
  if(replace)history.replaceState({partyfon:route},'')
  else history.pushState({partyfon:route},'')
}
function App(){
  const [invite,setInvite]=useState(()=>configured?location.hash.match(/^#invite=([a-f0-9-]{36})$/i)?.[1]:undefined)
  function dismissInvite(){
    setInvite(undefined)
    history.replaceState(history.state,'',location.pathname+location.search)
  }
  const [jobs,setJobs]=useState<Job[]|null>()
  const [today,setToday]=useState(()=>minskToday())
  const [focus,setFocus]=useState<{day:string;id:string}>()
  const [page,setPage]=useState<Page>('calendar')
  const [resetDate,setResetDate]=useState(0)
  const [popup,pop]=useState<Popup>(null)
  const [quickPayments,setQuickPayments]=useState(false)
  const [editorId,edit]=useState<string>()
  const editor=editorId==='new'?'new':jobs?.find(job=>job.id===editorId)
  const [fault,setFault]=useState('')
  const [busy,setBusy]=useState(false)
  const menu=useRef<HTMLDivElement>(null)
  const signedIn=Boolean(jobs)
  const reconnect=jobs===undefined && Boolean(fault)
  function authFailed(error:unknown){
    setJobs(error instanceof SessionLoadError?undefined:null)
    setFault(error instanceof Error?error.message:'Не удалось проверить сеанс')
  }
  async function restore(){
    setFault('')
    try{
      const seed=import.meta.env.MODE==='live'||configured?[]:(await import('./examples')).examples(today)
      const restored=await init(seed)
      if(restored)restoreProfile(guestProfile())
      setJobs(restored)
    }catch(error){authFailed(error)}
  }
  function clearSession(){
    restoreProfile()
    setQuickPayments(false)
    setJobs(null);edit(undefined);pop(null);setFocus(undefined);setPage('calendar');setFault('')
    recordRoute({page:'calendar'},true)
  }
  useEffect(()=>{
    if(!configured||!signedIn)return
    const unsubscribe=watchLogout(clearSession)
    return ()=>{void unsubscribe.then(stop=>stop())}
  },[signedIn])
  useEffect(()=>{
    if(!reconnect)return
    window.addEventListener('online',restore)
    return ()=>window.removeEventListener('online',restore)
  },[reconnect])
  useEffect(()=>{
    void restore()
    const t=setInterval(()=>setToday(minskToday()),30000)
    recordRoute({page:'calendar'},true)
    function navigate(event:PopStateEvent){
      const route:Route=event.state?.partyfon??{page:'calendar'}
      setPage(route.page);edit(route.id);pop(route.dialog??null)
    }
    window.addEventListener('popstate',navigate)
    function key(e:KeyboardEvent){
      if(e.key==='Escape'){
        if(history.state?.partyfon?.dialog)history.back()
        else pop(null)
      }
    }
    function outside(e:PointerEvent){if(menu.current&&!menu.current.contains(e.target as Node))pop(p=>p==='menu'?null:p)}
    window.addEventListener('keydown',key)
    window.addEventListener('pointerdown',outside)
    return ()=>{clearInterval(t);window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',outside);window.removeEventListener('popstate',navigate)}
  },[])
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const info=new FormData(e.currentTarget)
    setBusy(true);setFault('')
    try{
      const password=String(info.get('password'))
      if(invite&&new TextEncoder().encode(password).length>72)throw new Error('Слишком длинный пароль. Максимум 72 байта.')
      const records=await login(String(info.get('login')),password,invite,String(info.get('name')??''))
      restoreProfile(guestProfile())
      if(invite)dismissInvite()
      setJobs(records)
    }
    catch(err){authFailed(err)}finally{setBusy(false)}
  }
  async function persist(changes:Job[]){
    const records=await save(changes.map(j=>withHistory(j,jobs?.find(prev=>prev.id===j.id))))
    setJobs(old=>{
      if(!old)return old
      const all=new Map(old.map(j=>[j.id,j]))
      for(const j of records)all.set(j.id,j)
      return [...all.values()]
    })
  }
  async function signOut(){
    try{await logout();clearSession()}catch(e){setFault((e as Error).message)}
  }
  function open(id:string){pop(null);recordRoute({page,id});edit(id)}
  function add(){open('new')}
  function select(p:Page){pop(null);if(p!==page){recordRoute({page:p});setPage(p)}}
  function dialog(name:Dialog){recordRoute({page,dialog:name});pop(name)}
  function back(){history.back()}
  if(!jobs)return <div className="auth"><form onSubmit={submit}><Logo/>
    {reconnect?<><span role="alert">{fault}</span>
      <button type="button" className="btn primary" onClick={restore}>Повторить</button>
      <button type="button" className="btn" onClick={signOut}>Выйти</button>
    </>:jobs===undefined?<p>Загрузка…</p>:<>
      {invite&&<label>Имя<input required name="name" autoComplete="name" maxLength={100}/></label>}
      <label>{invite?'Электронная почта':'Логин'}<input required name="login" type={invite?'email':'text'} placeholder={invite?undefined:'Логин или электронная почта'} autoComplete="username"/></label>
      <label>Пароль<input required name="password" type="password" autoComplete={invite?'new-password':'current-password'} minLength={invite?8:undefined} placeholder={invite?'От 8 символов':undefined}/></label>
      {fault&&<span role="alert">{fault}</span>}
      <button className="btn primary" disabled={busy}>{invite?'Зарегистрироваться':'Войти'}</button>
      {invite&&<button type="button" className="btn" disabled={busy} onClick={()=>{dismissInvite();setFault('')}}>Ко входу</button>}
    </>}
  </form></div>
  if(invite)return <div className="auth"><section className="prefs"><p>Для регистрации по приглашению выйдите из текущего профиля.</p>
    <button className="btn" onClick={dismissInvite}>Отмена</button> <button className="btn primary" onClick={signOut}>Выйти</button>
    {fault&&<p role="alert">{fault}</p>}</section></div>
  const admin=configured&&!guestProfile()
  const common={jobs,today,onOpen:(job:Job)=>open(job.id),onAdd:add}
  return <>
    <div className="app-shell" hidden={!!editor}>
      <header className="app-header">
        <Logo/>
        <nav>
          <button aria-pressed={page==='calendar'} onClick={()=>select('calendar')}><CalendarRange/>Календарь</button>
          <button aria-pressed={page==='ledger'} onClick={()=>select('ledger')}><BriefcaseBusiness/>Учёт работ</button>
        </nav>
        <div className="header-right">
          {!configured&&<span className="demo" title="Пример с вымышленными данными. Изменения хранятся до перезагрузки.">Демо</span>}
          {page==='calendar'&&<button className="btn primary add-job" onClick={add}><Plus/>Добавить<span> работу</span></button>}
          <div className="menu-anchor" ref={menu}>
            <button className="icon-btn menu-toggle" aria-label="Меню" aria-expanded={popup==='menu'}
              data-quick-payments={page==='ledger'&&quickPayments} onClick={()=>pop(popup==='menu'?null:'menu')}><Ellipsis/></button>
            {popup==='menu'&&<div className="app-menu">
              {page==='calendar'&&<button onClick={()=>{setFocus(undefined);setResetDate(n=>n+1);pop(null)}}><CalendarRange/>Сегодня</button>}
              {page==='ledger'&&<button aria-pressed={quickPayments} onClick={()=>{
                setQuickPayments(active=>!active)
                pop(null)
                menu.current?.querySelector('button')?.focus()
              }}>{quickPayments?<Check/>:<Wallet/>}Быстрый ввод оплат</button>}
              <button onClick={()=>dialog('tutorial')}><BookOpen/>Туториал</button>
              <button onClick={()=>dialog('settings')}><Settings2/>Настройки</button>
              {configured?<button onClick={signOut}><LogOut/>Выйти</button>:<p>Демо. Изменения действуют до перезагрузки страницы.</p>}
              {fault&&<span role="alert">{fault}</span>}
            </div>}
          </div>
        </div>
      </header>
      {page==='calendar'?<Calendar key={focus?.id??resetDate} initialDay={focus?.day} {...common} onSave={persist} onLedger={()=>select('ledger')}/>:<Ledger {...common} quickPayments={quickPayments} onPay={persist} onCalendar={()=>select('calendar')}/>}
    </div>
    {editor&&<Editor jobs={jobs} key={editor==='new'?'new':editor.id} job={editor==='new'?undefined:editor}
      onClose={back} onSave={async j=>{
        await persist([j])
        if(history.state?.partyfon?.id!==editorId)return
        if(editor==='new'){
          const day=calendarPlan(j).first
          setFocus(day?{day,id:j.id}:undefined)
          setPage(day?'calendar':'ledger')
          recordRoute({page:day?'calendar':'ledger'},true)
          edit(undefined)
        }else back()
      }}/>}
    {popup==='settings'&&<Settings rotate={rotate} close={back} admin={admin?()=>dialog('admin'):undefined}/>}
    {popup==='admin'&&admin&&<Admin close={back}/>}
    {popup==='tutorial'&&<div className="shade" onClick={back}><section className="prefs" role="dialog" aria-label="Туториал" onClick={e=>e.stopPropagation()}>
      <header><BookOpen/><h2>Туториал</h2><button className="icon-btn" onClick={back} aria-label="Закрыть"><X/></button></header>
      <p>Здесь будут инструкции по работе на площадке.<br/>Позже сюда добавятся памятки по монтажу, дежурству и демонтажу.</p>
    </section></div>}
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
