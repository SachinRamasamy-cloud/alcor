import {execFileSync} from 'node:child_process'
import {expect,test} from '@playwright/test'

const origin='https://megaplay.buzz'
for(const width of [390,1280]){
  test('MegaPlay frame, recovery, audio and episode navigation at '+width,async({page})=>{
    const clip=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=160x90:rate=10',
      '-t','3','-c:v','libvpx','-f','webm','pipe:1']).toString('base64')
    await page.setViewportSize({width,height:800})
    await page.route('https://**/*',route=>route.abort())
    await page.route('https://graphql.anilist.co/**',route=>route.fulfill({json:{data:{Media:{
      id:113415,idMal:40748,title:{english:'JUJUTSU KAISEN'},type:'ANIME',episodes:24,status:'FINISHED'
    }}}}))
    await page.route('**/playback/mapping/*',route=>route.fulfill({status:204}))
    await page.route('**/playback/media/*/episodes',route=>route.fulfill({json:['1','2'].map(key=>({
      key,label:key,kind:'regular',released_at:'2020-11-01T00:00:00Z'
    }))}))
    await page.route('**/playback/resolve',route=>route.fulfill({json:{embed:'megaplay',mal_id:40748}}))
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html',body:
      '<video muted autoplay loop src="data:video/webm;base64,'+clip+'"></video>'+
      '<button onclick="parent.postMessage({event: &quot;error&quot;}, &quot;*&quot;)">Simulate error</button>'}))
    await page.goto('/anime/anilist-113415/watch?episode=1')
    await page.getByRole('button',{name:'Load MegaPlay'}).click()
    const iframe=page.locator('.megaplay-stage iframe')
    await expect(iframe).toHaveAttribute('src',origin+'/stream/ani/113415/1/sub')
    const frame=page.frameLocator('.megaplay-stage iframe')
    await expect.poll(()=>frame.locator('video').evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(0)
    await page.getByRole('button',{name:'DUB',exact:true}).click()
    await expect(iframe).toHaveAttribute('src',origin+'/stream/ani/113415/1/dub')
    await frame.getByRole('button').click()
    await expect(page.locator('.watch-recovery')).toBeVisible()
    await page.getByRole('button',{name:'Try alternate link'}).click()
    await expect(iframe).toHaveAttribute('src',origin+'/stream/mal/40748/1/dub')
    await page.getByRole('link',{name:'Next episode'}).click()
    await page.getByRole('button',{name:'Load MegaPlay'}).click()
    await expect(iframe).toHaveAttribute('src',/\/113415\/2\/(sub|dub)$/)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('AniKoto first, error recovery and per-language alternate paths',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  await page.route('https://graphql.anilist.co/**',route=>route.fulfill({json:{data:{Media:{
    id:113415,idMal:40748,title:{english:'JUJUTSU KAISEN'},type:'ANIME',episodes:24,status:'FINISHED'
  }}}}))
  await page.route('**/playback/mapping/*',route=>route.fulfill({status:204}))
  await page.route('**/playback/media/*/episodes',route=>route.fulfill({json:[{
    key:'1',label:'1',kind:'regular',released_at:'2020-11-01T00:00:00Z',modes:['sub']
  }]}))
  await page.route('**/playback/resolve',route=>route.fulfill({json:{embed:'megaplay',mal_id:40748,anikoto:{sub:10789}}}))
  await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html',body:
    '<button onclick="parent.postMessage({event: &quot;error&quot;}, &quot;*&quot;)">Fail</button>'}))
  await page.goto('/anime/anilist-113415/watch?episode=1')
  await page.getByRole('button',{name:'Load MegaPlay'}).click()
  const iframe=page.locator('.megaplay-stage iframe')
  await expect(iframe).toHaveAttribute('src',origin+'/stream/s-2/10789/sub')
  await page.frameLocator('.megaplay-stage iframe').getByRole('button').click()
  await expect(iframe).toHaveAttribute('src',origin+'/stream/ani/113415/1/sub')
  await page.frameLocator('.megaplay-stage iframe').getByRole('button').click()
  await expect(iframe).toHaveAttribute('src',origin+'/stream/mal/40748/1/sub')
  await page.getByRole('button',{name:'DUB',exact:true}).click()
  await expect(iframe).toHaveAttribute('src',origin+'/stream/ani/113415/1/dub')
})
