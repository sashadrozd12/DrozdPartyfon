import {useState} from 'react'

// Keep the original owner's keys and isolate guests sharing this browser.
let suffix=''
export function selectProfile(id=''){suffix=id?'.'+id:''}
export function preferenceKey(name:string){return name+suffix}
export function readPref(name:string){
  try{return localStorage.getItem(preferenceKey(name))}catch{return null}
}
export function writePref(name:string,value:string){
  try{localStorage.setItem(preferenceKey(name),value)}catch{/* private mode */}
}
export function usePreference<T>(name:string,fallback:T,valid:(v:unknown)=>boolean,initial?:T){
  const key='partyfon.'+name
  const [value,setValue]=useState<T>(()=>{
    if(initial!==undefined)return initial
    try{
      const saved=JSON.parse(readPref(key)??'null')
      if(valid(saved))return saved as T
    }catch{/* ignore malformed settings */}
    return fallback
  })
  return [value,(next:T)=>{setValue(next);writePref(key,JSON.stringify(next))}] as const
}
