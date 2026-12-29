import {expect,test} from '@playwright/test'

test('a silent first server falls back to a decoded frame without another resolve',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  let requests=0
  await page.route('**/playback/resolve',async route=>{
    requests++
    const {sources:[broken,working]}=await (await route.fetch()).json()
    await route.fulfill({json:{sources:[{...broken,url:'/silent.webm'},working],subtitles:[]}})
  })
  let release!:()=>void
  const gate=new Promise<void>(done=>{release=done})
  await page.route('**/silent.webm',async route=>{
    await gate
    await route.abort().catch(()=>{})
  })
  try{
    await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f/watch?episode=1')
    const video=page.locator('video')
    await expect.poll(()=>video.evaluate(v=>v.readyState).catch(()=>0),{timeout:15000}).toBeGreaterThan(0)
    await page.locator('.vjs-big-play-button').click()
    await expect.poll(()=>video.evaluate(v=>v.videoWidth>0&&v.currentTime>0.2&&
      v.getVideoPlaybackQuality().totalVideoFrames>1)).toBe(true)
    expect(requests).toBe(1)
  }finally{release()}
})
