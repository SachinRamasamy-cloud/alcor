export function floatingHeader(y:number,current:boolean){
  return current ? y>=40 : y>80
}
export function readRecent(raw:string|null):string[]{
  try{
    const data:unknown=JSON.parse(raw??'[]')
    return Array.isArray(data)?data.filter((x):x is string=>typeof x==='string'&&x.length<=120).slice(0,5):[]
  }catch{return []}
}
export function remember(items:string[],value:string){
  return [value,...items.filter(x=>x.toLowerCase()!==value.toLowerCase())].slice(0,5)
}
