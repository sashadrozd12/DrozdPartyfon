import {intersects} from './domain.ts'
import {amount} from './amount.ts'
export {amount} from './amount.ts'
import type {Job} from './model.ts'

const rubles=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})
export const money=(cents:number)=>rubles.format(cents/100)+' BYN'

type Entry={job:Job;kind:'received'|'expected'|'estimated'|'unknown';cents:number}
export function income(jobs:Job[],from:string,until:string){
  const rows:Entry[]=[]
  const result={received:0,expected:0,estimated:0,unknown:0,rows}
  for(const job of jobs){
    if(from&&until){
      if(job.paidOn?job.paidOn<from||job.paidOn>until:!intersects(job,from,until))continue
    }
    const cents=amount(job.earnings)
    if(cents===undefined){
      result.unknown++
      rows.push({job,kind:'unknown',cents:0})
    }else{
      const kind=job.paidOn?'received':'expected'
      rows.push({job,kind,cents})
      result[kind]+=cents
    }
  }
  return result
}
