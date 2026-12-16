// Keep money in integer kopecks, including values pasted from spreadsheets.
export function amount(value:string):number|undefined{
  const match=/^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim().replace(/[ \u00a0\u202f]/g,''))
  if(!match)return undefined
  const cents=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'))
  return Number.isSafeInteger(cents)?cents:undefined
}
