import {expect,test} from '@playwright/test'

for(const width of [320,1280]){
  test('featured to details and trailer without stream resolution at '+width,async({page})=>{
    await page.setViewportSize({width,height:800})
    await page.emulateMedia({reducedMotion:'reduce'})
    const media={id:1,type:'ANIME',title:{english:'Test series'},status:'FINISHED',episodes:3,
      coverImage:{large:'https://s4.anilist.co/test.jpg'},description:'A short synopsis.',genres:['Adventure'],
      trailer:{site:'youtube',id:'12345678901'},duration:23}
    let resolved=0
    await page.route('https://**/*',route=>route.abort())
    await page.route('https://graphql.anilist.co/**',route=>{
      const query=route.request().postDataJSON().query
      return route.fulfill({json:{data:query.includes('AlcorHome')?
        {anime:{media:[media]},manga:{media:[]},genres:['Adventure']}:{Media:media}}})
    })
    await page.route('**/playback/media/*/episodes',route=>route.fulfill({json:[
      {key:'2',label:'2',kind:'regular',released_at:'2020-01-01T00:00:00Z'}
    ]}))
    await page.route('**/playback/resolve',route=>{resolved++;return route.abort()})
    await page.goto('/')
    await expect(page.locator('.feature-stage h1')).toHaveText('Test series')
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.getByRole('link',{name:'View details'}).click()
    await expect(page.locator('.episode-cards li')).toHaveCount(3)
    await expect(page.getByRole('link',{name:'Play episode 2'})).toBeVisible()
    await page.getByRole('button',{name:'Watch trailer'}).click()
    await expect(page.locator('iframe')).toHaveAttribute('src',/^https:\/\/www\.youtube-nocookie\.com\/embed\/12345678901\?autoplay=1$/)
    await page.keyboard.press('Escape')
    await expect(page.locator('iframe')).toHaveCount(0)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(resolved).toBe(0)
  })
}

test('portrait cards share dimensions, reveal facts on intent and use the exact playable key',async({page})=>{
  const media={id:1,type:'ANIME',title:{english:'Series'},status:'RELEASING',episodes:12,
    coverImage:{large:'https://s4.anilist.co/test.jpg'},genres:['Adventure','Drama'],averageScore:82}
  const group={media:[media]}
  const home={anime:group,manga:{media:[]},genres:[]}
  const browse={latest:group,popular:group,trending:group,top:group,ongoing:group}
  await page.route('https://**/*',route=>route.abort())
  await page.route('https://graphql.anilist.co/**',route=>{
    const query=route.request().postDataJSON().query
    return route.fulfill({json:{data:query.includes('AlcorHome')?home:query.includes('AlcorBrowse')?browse:{Media:media}}})
  })
  await page.route('**/playback/media/*/episodes',route=>route.fulfill({json:[
    {key:'7',label:'7',kind:'regular',released_at:'2020-01-01T00:00:00Z'}
  ]}))
  const keys:string[]=[]
  await page.route('**/playback/resolve',route=>{
    keys.push(route.request().postDataJSON().episode_key)
    return route.fulfill({json:{sources:[],subtitles:[]}})
  })
  await page.setViewportSize({width:1794,height:952})
  await page.goto('/')
  const poster=page.locator('.mobile-media-rail .poster-wrap').first()
  await expect(poster).toBeVisible()
  const box=(await poster.boundingBox())!
  expect(box.height/box.width).toBeCloseTo(1.5,1)
  await expect(poster.locator('.poster-overlay')).toHaveCSS('opacity','0')
  await poster.hover()
  await expect(poster.locator('.poster-overlay')).toHaveCSS('opacity','1')
  await expect(poster.getByText('12 episodes')).toBeVisible()
  await expect(poster.getByText('Adventure')).toBeVisible()
  await page.mouse.move(0,0)
  await expect(poster.locator('.poster-overlay')).toHaveCSS('opacity','0')
  await page.goto('/anime')
  const rail=page.locator('.browse-rail .poster-wrap').first()
  await expect(rail).toBeVisible()
  const next=(await rail.boundingBox())!
  expect(Math.abs(next.width-box.width)).toBeLessThan(1)
  expect(Math.abs(next.height-box.height)).toBeLessThan(1)
  const play=rail.getByRole('link',{name:'Play Series'})
  await play.focus()
  await expect(play).toHaveCSS('opacity','1')
  expect(keys).toEqual([])
  await play.press('Enter')
  await expect(page).toHaveURL(/watch\?episode=7$/)
  await expect.poll(()=>keys).toEqual(['7'])
})
