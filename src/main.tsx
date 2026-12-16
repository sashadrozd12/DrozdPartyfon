import {useEffect,useRef,useState, type FormEvent} from 'react'
import {createRoot} from 'react-dom/client'
import {AudioLines,BookOpen,CalendarDays,Ellipsis,Layers3,LogOut,Plus,Settings2,X} from 'lucide-react'
import '@fontsource-variable/manrope'
import './app.css'
import Calendar from './Calendar'
import Ledger from './Ledger'
import Editor from './Editor'
import Settings,{applyTheme,currentTheme} from './Settings'
import {init,login,logout,save,configured,SessionLoadError,watchLogout} from './storage'
import {minskToday} from './time'
import {recordedDates,withHistory} from './domain'
import type {Job} from './model'

applyTheme(currentTheme())
const root=document.documentElement
// Freeze the layout orientation during text entry. The on-screen keyboard
// may reduce the visual viewport to a fraction of the actual screen.
let autoTurn=0,manualTurns=0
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
function rotate(){manualTurns=(manualTurns+1)%4;fit()}
fit()
window.addEventListener('resize',fit)
window.visualViewport?.addEventListener('resize',fit)
window.visualViewport?.addEventListener('scroll',fit)
window.addEventListener('focusout',()=>requestAnimationFrame(fit))
function Logo(){return <span className="brand"><i><AudioLines strokeWidth={2.6}/></i><b>Drozd<span>Partyfon</span></b></span>}

type Page='calendar'|'ledger'
type Popup='menu'|'tutorial'|'settings'|null
function App(){
  const [jobs,setJobs]=useState<Job[]|null>()
  const [today,setToday]=useState(()=>minskToday())
  const [focus,setFocus]=useState<{day:string;id:string}>()
  const [page,setPage]=useState<Page>('calendar')
  const [popup,pop]=useState<Popup>(null)
  const [editor,edit]=useState<Job|'new'|null>(null)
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
      setJobs(await init(seed))
    }catch(error){authFailed(error)}
  }
  function clearSession(){
    setJobs(null);edit(null);pop(null);setFocus(undefined);setPage('calendar');setFault('')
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
    function key(e:KeyboardEvent){if(e.key==='Escape')pop(null)}
    function outside(e:PointerEvent){if(menu.current&&!menu.current.contains(e.target as Node))pop(p=>p==='menu'?null:p)}
    window.addEventListener('keydown',key)
    window.addEventListener('pointerdown',outside)
    return ()=>{clearInterval(t);window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',outside)}
  },[])
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const info=new FormData(e.currentTarget)
    setBusy(true);setFault('')
    try{setJobs(await login(String(info.get('login')),String(info.get('password'))))}
    catch(err){authFailed(err)}finally{setBusy(false)}
  }
  async function persist(changes:Job[]){
    const records=changes.map(j=>withHistory(j,jobs?.find(prev=>prev.id===j.id)))
    await save(records)
    setJobs(old=>{
      const all=new Map(old?.map(j=>[j.id,j]))
      for(const j of records)all.set(j.id,j)
      return [...all.values()]
    })
  }
  async function signOut(){
    try{await logout();clearSession()}catch(e){setFault((e as Error).message)}
  }
  function add(){pop(null);edit('new')}
  function select(p:Page){pop(null);if(p==='ledger')setFocus(undefined);setPage(p)}
  if(!jobs)return <div className="auth"><form onSubmit={submit}><Logo/>
    {reconnect?<><span role="alert">{fault}</span>
      <button type="button" className="btn primary" onClick={restore}>Повторить</button>
      <button type="button" className="btn" onClick={signOut}>Выйти</button>
    </>:jobs===undefined?<p>Загрузка…</p>:<>
      <label>Логин<input required name="login" autoComplete="username"/></label>
      <label>Пароль<input required name="password" type="password" autoComplete="current-password"/></label>
      {fault&&<span role="alert">{fault}</span>}
      <button className="btn primary" disabled={busy}>Войти</button>
    </>}
  </form></div>
  const common={jobs,today,onOpen:(job:Job)=>edit(job),onAdd:add}
  return <>
    <div className="app-shell" hidden={!!editor}>
      <header className="app-header">
        <Logo/>
        <nav>
          <button aria-pressed={page==='calendar'} onClick={()=>select('calendar')}><CalendarDays/>Календарь</button>
          <button aria-pressed={page==='ledger'} onClick={()=>select('ledger')}><Layers3/>Учёт работ</button>
        </nav>
        <div className="header-right">
          {!configured&&<span className="demo" title="Пример с вымышленными данными. Изменения хранятся до перезагрузки.">Демо</span>}
          {page==='calendar'&&<button className="btn primary add-job" onClick={add}><Plus/>Добавить<span> работу</span></button>}
          <div className="menu-anchor" ref={menu}>
            <button className="icon-btn menu-toggle" aria-label="Меню" aria-expanded={popup==='menu'} onClick={()=>pop(popup==='menu'?null:'menu')}><Ellipsis/></button>
            {popup==='menu'&&<div className="app-menu">
              <button onClick={add}><Plus/>Добавить работу</button>
              <button onClick={()=>select(page==='ledger'?'calendar':'ledger')}>{page==='ledger'?<><CalendarDays/>Календарь</>:<><Layers3/>Учёт работ</>}</button>
              <button onClick={()=>pop('tutorial')}><BookOpen/>Туториал</button>
              <button onClick={()=>pop('settings')}><Settings2/>Настройки</button>
              {configured?<button onClick={signOut}><LogOut/>Выйти</button>:<p>Демо. Изменения действуют до перезагрузки страницы.</p>}
              {fault&&<span role="alert">{fault}</span>}
            </div>}
          </div>
        </div>
      </header>
      {page==='calendar'?<Calendar key={focus?.id} initialDay={focus?.day} {...common} onSave={persist}/>:<Ledger {...common} onPay={persist}/>}
    </div>
    {editor&&<Editor jobs={jobs} key={editor==='new'?'new':editor.id} job={editor==='new'?undefined:editor}
      onClose={()=>edit(null)} onSave={async j=>{
        await persist([j])
        if(editor==='new'){
          const day=recordedDates(j)[0]?.slice(0,10)
          setFocus(day?{day,id:j.id}:undefined)
          setPage(day?'calendar':'ledger')
        }
        edit(null)
      }}/>}
    {popup==='settings'&&<Settings rotate={rotate} close={()=>pop(null)}/>}
    {popup==='tutorial'&&<div className="shade" onClick={()=>pop(null)}><section className="prefs" role="dialog" aria-label="Туториал" onClick={e=>e.stopPropagation()}>
      <header><BookOpen/><h2>Туториал</h2><button className="icon-btn" onClick={()=>pop(null)} aria-label="Закрыть"><X/></button></header>
      <p>Здесь будут инструкции по работе на площадке.<br/>Позже сюда добавятся памятки по монтажу, дежурству и демонтажу.</p>
    </section></div>}
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
