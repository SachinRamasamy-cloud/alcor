import {test,expect} from '@playwright/test'

const path='/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f/watch?episode=1'

for(const late of [true,false]){
  test('partial resolution retries once, late SUB available '+late,async({page})=>{
    await page.route('https://**/*',route=>route.abort())
    let calls=0
    await page.route(/\/playback\/resolve(?:\?complete=true)?$/,async route=>{
      calls++
      expect(new URL(route.request().url()).search).toBe(calls===1?'':'?complete=true')
      const {sources:[broken,working]}=await (await route.fetch()).json()
      const sub={...broken,server:'early',mode:'sub'}
      const dub={...working,server:'other',mode:'dub'}
      const extra=calls===2&&late?[{...working,server:'late',mode:'sub'}]:[]
      await route.fulfill({json:{sources:[sub,dub,...extra],pending:true,subtitles:[]}})
    })
    await page.goto(path)
    const button=page.getByRole('button',{name:'Source, audio and quality'})
    if(late)await expect(button).toContainText('late')
    else{
      await expect(page.getByRole('alert')).toContainText('could not play')
      await page.getByRole('button',{name:'Try DUB'}).click()
      await expect(button).toContainText('other')
    }
    const video=page.locator('video')
    await expect.poll(()=>video.evaluate(v=>v.readyState)).toBeGreaterThan(0)
    await page.locator('.vjs-big-play-button').click()
    await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(0)
    await video.evaluate(v=>{v.currentTime=8})
    await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(8)
    expect(calls).toBe(2)
  })
}

test('retry resolves fresh sources for the same episode without reloading the page',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  let calls=0
  await page.route('**/playback/resolve',async route=>{
    const {sources}=await (await route.fetch()).json()
    expect(route.request().postDataJSON().episode_key).toBe('1')
    await route.fulfill({json:{sources:[sources[calls++]],pending:false,subtitles:[]}})
  })
  await page.goto(path)
  await page.evaluate(()=>{document.body.dataset.beforeRetry='yes'})
  await page.getByRole('button',{name:'Retry',exact:true}).click()
  await expect.poll(()=>page.locator('video').evaluate(v=>v.readyState)).toBeGreaterThan(0)
  await expect(page.locator('body')).toHaveAttribute('data-before-retry','yes')
  expect(calls).toBe(2)
})

test('try a new provider before another mirror on the failed provider',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  await page.route('**/playback/resolve',async route=>{
    const {sources:[broken,working]}=await (await route.fetch()).json()
    await route.fulfill({json:{sources:[
      {...broken,server:'early',mode:'sub'},
      {...working,server:'early',mode:'sub'},
      {...working,server:'other',mode:'dub'},
      {...working,server:'late',mode:'sub'}
    ],subtitles:[]}})
  })
  await page.goto(path)
  await expect(page.getByRole('button',{name:'Source, audio and quality'})).toContainText('late')
  await expect.poll(()=>page.locator('video').evaluate(v=>v.readyState)).toBeGreaterThan(0)
})
