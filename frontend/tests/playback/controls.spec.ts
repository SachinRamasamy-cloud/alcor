import {expect,test} from '@playwright/test'

for (const [width,height] of [[320,640],[390,844],[844,390],[1280,720],[1905,870]]) {
  test(`watch layout, seek and speed at ${width}×${height}`,async({page})=>{
    await page.setViewportSize({width,height})
    await page.route('https://**/*',route=>route.abort())
    await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f/watch?episode=1')
    const video=page.locator('video')
    await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.readyState)).toBeGreaterThan(0)
    const player=page.locator('.alcor-video')
    const frame=(await player.boundingBox())!
    const header=(await page.getByRole('banner').boundingBox())!
    expect(frame.y).toBeGreaterThanOrEqual(header.y+header.height)
    expect(frame.y+frame.height).toBeLessThanOrEqual(height)
    const title=(await page.getByRole('heading',{level:1}).boundingBox())!
    expect(title.y).toBeGreaterThanOrEqual(frame.y+frame.height-1)
    const next=page.getByRole('link',{name:'Play episode 2'})
    expect((await next.boundingBox())!.y).toBeGreaterThan(title.y+title.height)
    await page.locator('.vjs-big-play-button').click()
    await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(0)
    await video.evaluate((v:HTMLVideoElement)=>{v.pause();v.currentTime=3})
    const time=()=>video.evaluate((v:HTMLVideoElement)=>v.currentTime)
    await page.getByRole('button',{name:'Skip forward 10 seconds'}).click()
    await expect.poll(time).toBeCloseTo(13,0)
    await page.getByRole('button',{name:'Skip backward 10 seconds'}).click()
    await expect.poll(time).toBeCloseTo(3,0)
    await player.getByRole('button',{name:'Playback Rate'}).click()
    await player.getByRole('menuitemradio',{name:'2x',exact:true}).click()
    await expect.poll(()=>video.evaluate((v:HTMLVideoElement)=>v.playbackRate)).toBe(2)
    expect(await player.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight)).toBe(true)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await page.evaluate(()=>window.scrollY)).toBe(0)
    await next.click()
    await expect(page).toHaveURL(/episode=2$/)
    await expect(page.locator('[aria-current="true"]')).toContainText('Episode 2')
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0)
  })
}

test('touch controls and thumbnails respect the playable inventory',async({browser})=>{
  const page=await browser.newPage({viewport:{width:360,height:740},hasTouch:true,isMobile:true})
  try {
    await page.route('https://**/*',route=>route.abort())
    await page.route('**/api/v1/anime/*/episodes',route=>route.fulfill({json:{
      data:['1','2','3'].map(key=>({key,label:key,title:'Title '+key,image_url:'/brand/stars.svg'}))
    }}))
    await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f/watch?episode=1')
    await expect(page.locator('.watch-title')).toContainText('Title 1')
    await expect(page.locator('.watch-cards li')).toHaveCount(2)
    const next=page.getByRole('link',{name:'Play episode 2'})
    await expect(next).toContainText('Title 2')
    await expect.poll(()=>next.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0)
    await expect.poll(()=>page.locator('video').evaluate(v=>v.readyState)).toBeGreaterThan(0)
    await page.locator('.vjs-big-play-button').tap()
    await page.getByRole('button',{name:'Playback Rate'}).tap()
    await page.getByRole('menuitemradio',{name:'2x',exact:true}).tap()
    await expect.poll(()=>page.locator('video').evaluate(v=>v.playbackRate)).toBe(2)
  } finally {await page.close()}
})
