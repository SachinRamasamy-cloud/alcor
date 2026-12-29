// Only fixed public discovery pages. Never persist searches, user-seeded
// recommendations, personal filters, playback sources or title visits.
export function cacheableShelf(query:string, variables:Record<string,unknown>){
  return /^query Alcor(HomeBatch|Home|Browse|ShelfWindow)\b/.test(query)
    && Object.entries(variables).every(([key,value])=>
      key==='page'&&value===1 || key==='tomorrow'&&Number.isSafeInteger(value)
      || key==='type'&&(value==='ANIME'||value==='MANGA'))
}

export function shelfFreshness(age:number){
  return !Number.isFinite(age)||age<0||age>=300000?'expired':age>=240000?'refresh':'fresh'
}

type Entry<T>={at:number;data:T}
function open():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('alcor-public-shelves-v1',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('pages').createIndex('at','at')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
  })
}

async function read<T>(key:string):Promise<Entry<T>|undefined>{
  const db=await open()
  try{
    return await new Promise<Entry<T>|undefined>((resolve,reject)=>{
      const store=db.transaction('pages','readwrite').objectStore('pages')
      const request=store.get(key)
      request.onerror=()=>reject(request.error)
      request.onsuccess=()=>{
        const entry=request.result
        if(entry&&shelfFreshness(Date.now()-entry.at)==='expired'){
          store.delete(key)
          resolve(undefined)
        }else resolve(entry)
      }
    })
  }finally{db.close()}
}

async function write<T>(key:string,data:T){
  const db=await open()
  try{
    const store=db.transaction('pages','readwrite').objectStore('pages')
    store.put({at:Date.now(),data},key)
    // Newest first. Prune old dates and previous query shapes in this transaction.
    const cursor=store.index('at').openCursor(null,'prev')
    let count=0
    cursor.onsuccess=()=>{
      const row=cursor.result
      if(!row)return
      if(++count>8||shelfFreshness(Date.now()-Number(row.key))==='expired')row.delete()
      row.continue()
    }
  }finally{db.close()}
}

// GraphQL can return a partial response without a useful shelf. Do not let
// a failed refresh replace good data or turn a manual retry into another hit.
function complete(key:string,data:unknown){
  if(!data || typeof data!=='object')return false
  const {query}=JSON.parse(key) as {query:string}
  const records=data as Record<string,{media?:unknown;pageInfo?:{hasNextPage?:unknown}}>
  const pages=Array.from(query.matchAll(/(\w+):\s*Page\(\s*(page:)?/g))
  return pages.length>0 && (!query.includes('GenreCollection')||Array.isArray(records.genres))
    && pages.every(([,name,paginated])=>{
      const page=records[name]
      return Array.isArray(page?.media)&&(!paginated||typeof page.pageInfo?.hasNextPage==='boolean')
        &&page.media.every(item=>item?.title&&Number.isSafeInteger(item.id)&&item.isAdult===false)
    })
}

export async function cachedShelf<T>(key:string,fetchPage:(signal?:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<T>{
  // Storage may be disabled, full, blocked by another tab, or unavailable.
  let timer:ReturnType<typeof setTimeout>|undefined
  const entry=await Promise.race([
    read<T>(key).catch(()=>undefined),
    new Promise<undefined>(resolve=>{timer=setTimeout(resolve,60)}),
  ]).finally(()=>clearTimeout(timer))
  signal?.throwIfAborted()
  async function update(abort?:AbortSignal){
    const data=await fetchPage(abort)
    if(complete(key,data))void write(key,data).catch(()=>{})
    return data
  }
  if(!entry?.data)return update(signal)
  if(shelfFreshness(Date.now()-entry.at)==='refresh')void update().catch(()=>{})
  return entry.data
}
