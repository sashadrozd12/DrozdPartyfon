import {useEffect,useRef,useState} from 'react'
import {Check,ChevronLeft,ChevronRight,Settings2,X,RotateCw,Maximize,Minimize,Rows3} from 'lucide-react'
import colors from './palette.json'
import mark from './mark.svg?raw'
import {readPref,writePref} from './preferences'
type Palette=typeof colors[number]
const key='partyfon.theme'
const phaseKey='partyfon.phasePalette'
const compactKey='partyfon.compact'
export function restoreSettings(){
  document.documentElement.dataset.compact=String(readPref(compactKey)==='true')
  document.documentElement.dataset.phases=readPref(phaseKey)==='warm'?'warm':'color'
  applyTheme(currentTheme())
}
function applyPhases(value:string) {
  document.documentElement.dataset.phases=value
  writePref(phaseKey,value)
}
export function currentTheme(){
  const saved=readPref(key)
  return colors.find(x=>x.id===saved)??colors.find(x=>x.id==='teal-3')!
}
export function applyTheme(p:Palette){
  const root=document.documentElement
  const vars={'base':p.bg,'surface':p.surface,'ink':p.ink,'muted':p.muted,'accent':p.accent,
    'on-accent':p.onAccent,'danger':p.danger,'edge':p.line}
  Object.entries(vars).forEach(([name,value])=>root.style.setProperty('--'+name,value))
  root.dataset.theme=p.type
  root.style.colorScheme=p.type
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',p.bg)
  const icon=document.querySelector<HTMLLinkElement>('link[rel=icon]')
  if(icon)icon.href='data:image/svg+xml,'+encodeURIComponent(mark.replace('#35d3bd',p.accent)
    .replace('#00686c',p.accent).replace('stroke="white"','stroke="'+p.onAccent+'"'))
  writePref(key,p.id)
}
function Swatch({p}:{p:Palette}){
  return <i className="swatch" style={{background:'linear-gradient(135deg,'+p.bg+' 50%,'+p.accent+' 50%)'}}/>
}
export default function Settings({close,rotate,admin}:{close:()=>void;rotate:()=>void;admin?:()=>void}){
  const [full,setFull]=useState(Boolean(document.fullscreenElement))
  const [compact,setCompact]=useState(document.documentElement.dataset.compact==='true')
  function toggleCompact(){
    const next=String(!compact)
    document.documentElement.dataset.compact=next
    writePref(compactKey,next)
    setCompact(!compact)
  }
  const [error,setError]=useState('')
  useEffect(()=>{
    const update=()=>setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange',update)
    return ()=>document.removeEventListener('fullscreenchange',update)
  },[])
  async function toggleFull(){
    try {
      if(document.fullscreenElement)await document.exitFullscreen()
      else {
        await document.documentElement.requestFullscreen()
        if(matchMedia('(pointer:coarse)').matches&&document.documentElement.dataset.angle==='90'&&innerHeight>innerWidth){
          // Prefer real landscape for the system keyboard. CSS rotation remains the fallback.
          const orientation=screen.orientation as ScreenOrientation & {lock?:(value:'landscape')=>Promise<void>}
          try{await orientation?.lock?.('landscape')}catch{/* Not supported by every browser. */}
        }
      }
      setError('')
    }catch{setError('Браузер не разрешил полноэкранный режим.')}
  }
  const [theme,setTheme]=useState(currentTheme)
  const [palette,setPalette]=useState(document.documentElement.dataset.phases??'color')
  const [step,setStep]=useState('')
  const [hidden,hide]=useState(false)
  const timer=useRef<number>(0)
  useEffect(()=>()=>window.clearTimeout(timer.current),[])
  const options=step==='groups'?colors.filter((_,i)=>i%8===0):colors.filter(x=>x.group===step)
  function pick(p:Palette){
    if(step==='groups')setStep(p.group)
    else {applyTheme(p);setTheme(p)}
  }
  function stop(){clearTimeout(timer.current);hide(false)}
  return <div className={'shade'+(hidden?' preview':'')} onClick={close}>
    <section className="prefs" role="dialog" aria-label="Настройки" onClick={e=>e.stopPropagation()}>
      <header>{step?<button className="icon-btn" aria-label="Назад" onClick={()=>setStep(step==='groups'?'':'groups')}><ChevronLeft/></button>:<Settings2/>}
        <h2>{step==='groups'?'Цвет темы':step||'Настройки'}</h2>
        <button className="icon-btn" onClick={close} aria-label="Закрыть"><X/></button></header>
      {!step?<><button className="pref-open" onClick={()=>setStep('groups')}><Swatch p={theme}/>Тема <span>{theme.group} · {theme.name}</span><ChevronRight/></button>
        <div className="phase-options" role="group" aria-label="Цвета этапов">
          {(['color','warm'] as const).map(value=><button key={value} data-phases={value}
            aria-pressed={palette===value} onClick={()=>{applyPhases(value);setPalette(value)}}>
            <i/>{value==='color'?'Цветные этапы':'Тёплые этапы'}
          </button>)}
        </div>
        <button className="pref-open" role="switch" aria-checked={compact} onClick={toggleCompact}>
          <Rows3/>Минимальные отступы<span className="compact-switch"/>
        </button>
        <button className="pref-open" onClick={rotate}><RotateCw/>Повернуть на 90°</button>
        <button className="pref-open" onClick={toggleFull}>{full?<><Minimize/>Выйти из полноэкранного режима</>:<><Maximize/>На весь экран</>}</button>
        {admin&&<button className="pref-open" onClick={admin}><Settings2/>Администрирование<ChevronRight/></button>}
        {error&&<p role="alert">{error}</p>}</>:
        <div className="choices">{options.map(p=><button key={p.id} onClick={()=>pick(p)}
          onPointerDown={e=>{if(step!=='groups'){e.currentTarget.setPointerCapture(e.pointerId);timer.current=window.setTimeout(()=>{pick(p);hide(true)},480)}}}
          onPointerUp={stop} onPointerCancel={stop}><Swatch p={p}/>{step==='groups'?p.group:p.name}
          {(step==='groups'?theme.group===p.group:theme.id===p.id)&&<Check size={16}/>}</button>)}</div>}
    </section>
  </div>
}
