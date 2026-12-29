import {expect, test} from '@playwright/test'

const ref='76aaad3c-0eb9-5e5c-a47c-d190a2b1300f'
const series={site:'Crunchyroll',url:'https://www.crunchyroll.com/series/ABC'}
const first={site:series.site,title:'Episode 1 - Pilot',url:'https://www.crunchyroll.com/watch/ONE'}
const other={...first,title:'Episode 10 - Next',url:'https://www.crunchyroll.com/watch/TEN'}

for(const scenario of ['empty','outage','resolution','media','ambiguous','unmatched']){
  test('official episode recovery on '+scenario,async({page})=>{
    await page.route('https://**/*',route=>route.abort())
    const links=[series,other]
    if(scenario!=='unmatched')links.push(first)
    if(scenario==='ambiguous')links.push({...first,url:first.url+'B'})
    await page.route('**/api/v1/anime/'+ref,async route=>{
      const response=await route.fetch()
      await route.fulfill({json:{...await response.json(),providerLinks:links}})
    })
    const failure={status:503,json:{error:{code:'PROVIDER_UNAVAILABLE'}}}
    if(scenario==='empty'||scenario==='outage'){
      await page.route('**/playback/media/*/episodes',route=>route.fulfill(
        scenario==='empty'?{json:[]}:failure),{times:1})
    }else if(scenario==='media'){
      await page.route('**/playback/resolve',async route=>{
        const {sources}=await (await route.fetch()).json()
        await route.fulfill({json:{sources:[sources[0]],subtitles:[]}})
      },{times:1})
    }else await page.route('**/playback/resolve',route=>route.fulfill(failure),{times:1})
    await page.goto('/anime/'+ref+'/watch?episode=1')
    const exact=scenario!=='ambiguous'&&scenario!=='unmatched'
    const link=page.locator('#providers a')
    await expect(link).toHaveAttribute('href',exact?first.url:series.url)
    await expect(link).toHaveAccessibleName(exact?'Open episode 1 on Crunchyroll':'Open on Crunchyroll')
    await expect(link).toHaveAttribute('rel','noopener noreferrer')
    await expect(page.getByRole('alert')).not.toContainText("Couldn't complete")
    await page.getByRole('button',{name:'Retry',exact:true}).click()
    await expect.poll(()=>page.locator('video').evaluate(v=>v.readyState)).toBeGreaterThan(0)
    await expect(link).toHaveCount(0)
  })
}
