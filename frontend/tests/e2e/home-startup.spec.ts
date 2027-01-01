import {expect,test} from '@playwright/test'
import {candidateResponse} from '../../src/features/recommendations/candidate-fixture'

for(const width of [375,1440])test('independent home shelves during stalled replacement at '+width,async({page})=>{
  await page.setViewportSize({width,height:850})
  const title=(id:number)=>({id,type:'ANIME',title:{english:'Story '+id},description:'Synopsis',status:'FINISHED',
    format:'TV',episodes:12,averageScore:80,genres:['Fantasy'],coverImage:{large:'https://s4.anilist.co/'+id+'.svg'}})
  const batch=(start:number)=>({media:Array.from({length:24},(_,i)=>title(start+i)),pageInfo:{hasNextPage:false}})
  let release!:()=>void,waiting=false,favorites=0
  const pause=new Promise<void>(done=>{release=done})
  await page.route('https://s4.anilist.co/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"/>'}))
  await page.route('https://graphql.anilist.co/**',async route=>{
    const {query,variables}=route.request().postDataJSON()
    if(query.includes('AlcorHomeBatch')){
      await route.fulfill({json:{data:{anime:{...batch(1),pageInfo:{hasNextPage:true}},manga:{media:[]},genres:['Fantasy'],trending:batch(51),
        airing:batch(81),upcoming:batch(111),newMovies:batch(141),topAnime:batch(171)}}})
    }else if(query.includes('AlcorShelfWindow')){
      expect(variables.page).toBe(2)
      waiting=true
      await pause
      await route.fulfill({json:{data:{anime:batch(25),manga:{media:[],pageInfo:{hasNextPage:false}}}}})
    }else await route.abort()
  })
  await page.route('**/api/v1/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname
    if(path.endsWith('/candidate-state')){
      const result=candidateResponse({body:req.postData()},Array.from({length:24},(_,i)=>i+1))
      return route.fulfill({json:await result.json()})
    }
    if(path.endsWith('/favorites')){
      if(++favorites===1)return route.fulfill({status:503,json:{error:{code:'UPSTREAM_UNAVAILABLE'}}})
      return route.fulfill({json:{data:[],total:0,preferences_version:1,next_cursor:null}})
    }
    if(path.endsWith('/preferences'))return route.fulfill({json:{data:{discovery_mode:'new_to_me',favorite_media_ids:[]},version:1}})
    return route.fulfill({json:[]})
  })
  await page.goto('/tests/e2e/shelf-refill-preview.html?home')
  await expect.poll(()=>waiting).toBe(true)
  const rail=page.getByRole('region',{name:'Trending now'})
  await expect(rail.getByRole('article')).toHaveCount(12)
  await expect(rail.locator('img').first()).toBeVisible()
  await expect(page.getByRole('heading',{name:'Popular anime'})).toBeVisible()
  await expect.poll(()=>favorites).toBe(2)
  await expect(page.getByRole('alert')).toHaveCount(0)
  release()
  await expect(page.getByRole('heading',{name:'Story 25',level:1})).toBeVisible()
  await expect(page.getByRole('region',{name:'Popular anime'}).getByRole('article')).toHaveCount(12)
  await expect(rail.getByRole('article')).toHaveCount(12)
})
