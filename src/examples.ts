import type {Job} from './model'
import {uuid} from './parse'
import {withHistory} from './domain'
import {offset} from './time'
import {addDays} from './domain'

// Synthetic records for the in-memory preview only. Never send these to a database.
export function examples(today:string):Job[]{
  function job(venue:string,address:string,day:number,times:number[],finished=false):Job{
    const [load,setup,ready,start,end,warehouse]=times.map(h=>offset(addDays(today,day)+'T00:00',h*60))
    return {id:uuid(),venue,address,load,setup,ready,start,end,warehouse,
      mass:'',power:'',volume:'',crew:'',note:'',earnings:'',participation:'both',
      assembly:finished?[{start:load,end:ready}]:[],confirmed:finished,
      teardown:finished?{start:end,end:offset(warehouse,30)}:undefined}
  }
  const main=job('Арена «Волна»','пр-т Мира, 18',0,[7,9,14,18,22,23.5])
  Object.assign(main,{crew:'8',mass:'3650',power:'18700',volume:'32,5',note:'Вход со стороны служебной парковки.',duty:{start:main.start,end:main.end}})
  const night=job('Концертный зал «Орбита»','ул. Театральная, 5',2,[14,15.5,26,34,38,40])
  const open=job('Павильон № 4','Выставочная ул., 17',1,[5,6.5,10,12,15,16])
  const last=job('Клуб «Сигнал»','наб. Речная, 26',5,[10,11.5,16,19,23,23.75])
  const previous=job('Культурный центр «Маяк»','ул. Озёрная, 7',-1,[8,9,13,16,19,21])
  const due=job('Студия «Пульс»','ул. Новая, 34',-3,[9,10,14,17,20,21],true)
  const other=job('Зал «Сфера»','ул. Садовая, 12',-5,[6,8,15,16,20,22],true)
  const paid=job('Лофт «Ритм»','пер. Летний, 2',-8,[11,12,16,19,21,23],true)
  paid.paidOn=addDays(today,-6)
  paid.earnings='185,50'
  due.earnings='142'
  other.earnings='240'
  open.earnings='160'
  return [main,open,night,last,previous,due,other,paid].map(j=>withHistory(j))
}
