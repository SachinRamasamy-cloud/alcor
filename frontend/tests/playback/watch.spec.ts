import {expect,test} from '@playwright/test'
for(const width of [390,1280]){
  test('guest playback, fallback, subtitles and navigation at '+width,async({page})=>{
    await page.setViewportSize({width,height:800})
    await page.route('https://**/*',route=>route.abort())
    await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f')
    await expect(page.getByRole('link',{name:'Play episode 1'})).toBeVisible()
    await page.getByRole('link',{name:'Play',exact:true}).click()
    const video=page.locator('video')
    await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.readyState)).toBeGreaterThan(0)
    await page.locator('.vjs-big-play-button').click()
    await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(0)
    await video.evaluate((v:HTMLVideoElement)=>{v.currentTime=8})
    await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(8)
    await expect(page.getByText('Test caption',{exact:true})).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.getByRole('link',{name:'Next episode'}).click()
    await expect(page).toHaveURL(/episode=2$/)
    await expect(page.getByRole('link',{name:'Previous episode'})).toBeVisible()
    await expect(video).toHaveCount(1)
  })
}
