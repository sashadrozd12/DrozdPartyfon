import {useEffect,useRef,useState} from 'react'
import {Check,ChevronLeft,ChevronRight,Settings2,X,RotateCw,Maximize,Minimize,Rows3} from 'lucide-react'
import colors from './palette.json'
import mark from './mark.svg?raw'
type Palette=typeof colors[number]
const key='partyfon.theme'
const phaseKey='partyfon.phasePalette'
const compactKey='partyfon.compact'
try {if(localStorage.getItem(compactKey)==='true')document.documentElement.dataset.compact='true'}catch{}
function applyPhases(value:string) {
  document.documentElement.dataset.phases=value
  try {localStorage.setItem(phaseKey,value)}catch{}
}
try {if(localStorage.getItem(phaseKey)==='warm')document.documentElement.dataset.phases='warm'}catch{}
export function currentTheme(){
  let saved=null
  try {saved=localStorage.getItem(key)}catch{}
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
  try {localStorage.setItem(key,p.id)}catch{}
}
function Swatch({p}:{p:Palette}){
  return <i className="swatch" style={{background:'linear-gradient(135deg,'+p.bg+' 50%,'+p.accent+' 50%)'}}/>
}
export default function Settings({close,rotate}:{close:()=>void;rotate:()=>void}){
  const [full,setFull]=useState(Boolean(document.fullscreenElement))
  const [compact,setCompact]=useState(document.documentElement.dataset.compact==='true')
  function toggleCompact(){
    const next=String(!compact)
    document.documentElement.dataset.compact=next
    try {localStorage.setItem(compactKey,next)}catch{}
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
      else await document.documentElement.requestFullscreen()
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
        {error&&<p role="alert">{error}</p>}</>:
        <div className="choices">{options.map(p=><button key={p.id} onClick={()=>pick(p)}
          onPointerDown={e=>{if(step!=='groups'){e.currentTarget.setPointerCapture(e.pointerId);timer.current=window.setTimeout(()=>{pick(p);hide(true)},480)}}}
          onPointerUp={stop} onPointerCancel={stop}><Swatch p={p}/>{step==='groups'?p.group:p.name}
          {(step==='groups'?theme.group===p.group:theme.id===p.id)&&<Check size={16}/>}</button>)}</div>}
    </section>
  </div>
}
