import type {Day,Stamp} from './model'
import {addDays} from './domain.ts'
export const pad=(n:number)=>String(n).padStart(2,'0')
const local = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Europe/Minsk',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'
})
export function minskNow(value=new Date()):Stamp{
  const p=Object.fromEntries(local.formatToParts(value).map(part=>[part.type,part.value]))
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute
}
export const minskToday=(value=new Date())=>minskNow(value).slice(0,10)
export const civil=(d:Date):Day=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
export const dateOf=(d:Day)=>new Date(d+'T12:00')
export const midnight=(d:Day)=>d+'T00:00'
export const dayOf=(t:Stamp)=>t.slice(0,10)
export const timeOf=(t:Stamp)=>t.slice(11,16)
export const minute=(t:Stamp)=>Number(t.slice(11,13))*60+Number(t.slice(14,16))
export function offset(t:Stamp,m:number){
  const n=minute(t)+m, d=Math.floor(n/1440), min=n-d*1440
  return addDays(dayOf(t),d)+'T'+pad(Math.floor(min/60))+':'+pad(min%60)
}
export const numberOf=(d:Day)=>Number(d.slice(8))
export const weekDay=(d:Day)=>['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][dateOf(d).getDay()]
export const monthName=(d:Day)=>['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'][Number(d.slice(5,7))-1]
export const monthStart=(d:Day)=>d.slice(0,8)+'01'
export const shiftMonth=(d:Day,n:number)=>{
  const date=dateOf(monthStart(d))
  date.setMonth(date.getMonth()+n)
  return civil(date)
}
export const days=(d:Day,n:number)=>Array.from({length:n},(_,i)=>addDays(d,i))
export function rangeLabel(d:Day,n:number){
  const end=addDays(d,n-1),year=d.slice(0,4)
  const first=numberOf(d)+(d.slice(0,7)===end.slice(0,7)?'':' '+monthName(d))+(year===end.slice(0,4)?'':' '+year)
  return (n>1?first+' – ':'')+numberOf(end)+' '+monthName(end)+' '+end.slice(0,4)
}
