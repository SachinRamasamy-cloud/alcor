import {expect,test} from '@playwright/test'

test('the live local index supplies multiple series and episodes without individual mappings',async({page})=>{
  test.setTimeout(90000)
  await page.route('https://**/*',route=>route.abort())
  await page.route('https://graphql.anilist.co/**',route=>{
    const {variables}=route.request().postDataJSON()
    const id=variables.id
    return route.fulfill({json:{data:{Media:{id,title:{english:'Fixture '+id},type:'ANIME',
      status:'FINISHED',episodes:2,genres:[],isAdult:false}}}})
  })
  const selections:unknown[]=[]
  page.on('request',request=>{
    if(request.url().endsWith('/playback/resolve')) selections.push(request.postDataJSON())
  })
  for(const [id,key] of [[1,2],[2,1]]){
    const reference='anilist-'+id
    await page.goto('/anime/'+reference)
    const episode=page.getByRole('link',{name:'Play episode '+key})
    await expect(episode).toBeVisible()
    if(id===2)await expect(page.getByRole('link',{name:'Play episode 2'})).toHaveCount(0)
    expect(selections).toHaveLength(id-1)
    await episode.click()
    await page.locator('.vjs-big-play-button').click()
    await expect.poll(()=>page.locator('video').evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(0)
    expect(selections[id-1]).toEqual({reference,episode_key:String(key)})
  }
})
