import {expect,test} from '@playwright/test'

test('mock account saves on pause and seeks after reload without marking watched',async({page})=>{
  const id='76aaad3c-0eb9-5e5c-a47c-d190a2b1300f'
  await page.addInitScript(()=>{
    localStorage.setItem('sb-playback-auth-token',JSON.stringify({access_token:'browser-test',refresh_token:'unused',
      expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'browser-test'}}))
  })
  let rows:Record<string,unknown>[]=[]
  const writes:string[]=[]
  await page.route('https://**/*',route=>route.abort())
  // The fake browser session is for mocked private requests only.
  await page.route('**/api/v1/**',route=>route.continue({headers:{...route.request().headers(),authorization:undefined}}))
  await page.route('**/api/v1/ready',route=>route.fulfill({json:{status:'ready'}}))
  await page.route('**/api/v1/me/**',async route=>{
    const request=route.request()
    if(request.method()!=='GET')writes.push(request.url())
    if(request.url().endsWith('/playback/'+id)){
      if(request.method()==='PUT'){
        const body=request.postDataJSON()
        rows=[{...body,media_id:id,version:body.version+1,title:'Test'}]
        return route.fulfill({json:{version:body.version+1}})
      }
      return route.fulfill({json:rows})
    }
    return route.fulfill({status:404,json:{}})
  })
  await page.goto('/anime/'+id+'/watch?episode=1')
  const video=page.locator('video')
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.readyState)).toBeGreaterThan(0)
  await page.locator('.vjs-big-play-button').click()
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(0)
  await video.evaluate((v:HTMLVideoElement)=>{v.currentTime=9})
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(9)
  await video.evaluate((v:HTMLVideoElement)=>v.pause())
  await expect.poll(()=>rows[0]?.position_seconds).toBeGreaterThan(9)
  await page.reload()
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(9)
  expect(writes.every(url=>url.endsWith('/me/playback/'+id))).toBe(true)
})
