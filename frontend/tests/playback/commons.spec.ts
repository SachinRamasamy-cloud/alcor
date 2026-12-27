import {expect,test} from '@playwright/test'

// Opt-in only. This uses the running development stack and public services.
test('Commons release through the local Anivexa integration',async({page})=>{
  test.skip(process.env.ALCOR_LIVE_PLAYBACK!=='1','Requires the local resolver and external media')
  test.setTimeout(120000)
  await page.goto('http://127.0.0.1:5173/anime/anilist-6654')
  await page.getByRole('link',{name:'Play',exact:true}).click()
  await expect(page).toHaveURL(/watch\?episode=1$/)
  await page.locator('.vjs-big-play-button').click()
  const video=page.locator('video')
  const position=()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)
  await expect.poll(position,{timeout:30000}).toBeGreaterThan(1)
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.videoHeight)).toBeGreaterThanOrEqual(480)
  await video.evaluate((v:HTMLVideoElement)=>{v.currentTime=80})
  await expect.poll(position,{timeout:30000}).toBeGreaterThan(81)
  const before=await position()
  await page.getByRole('button',{name:'Source, audio and quality'}).click()
  await page.getByRole('menuitemradio',{name:/Silent.*240p/}).click()
  await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentSrc)).toContain('240p')
  await expect.poll(position,{timeout:30000}).toBeGreaterThan(before+1)
  expect(await video.evaluate((v:HTMLVideoElement)=>v.getVideoPlaybackQuality().totalVideoFrames)).toBeGreaterThan(0)
})
