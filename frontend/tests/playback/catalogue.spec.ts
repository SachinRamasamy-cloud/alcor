import {test,expect} from '@playwright/test'

for(const status of [200,503]){
  test('watch keeps metadata without a playable source, inventory '+status,async({page})=>{
    await page.route('https://**/*',route=>route.abort())
    await page.route('**/api/v1/anime/*/episodes',route=>route.fulfill({json:{data:[
      {key:'1',label:'1',kind:'regular',order:1,title:'Opening episode'},
      {key:'2',label:'2',kind:'regular',order:2,title:'Second episode'}
    ]}}))
    await page.route('**/playback/media/*/episodes',route=>route.fulfill({status,json:[]}))
    let resolutions=0
    await page.route('**/playback/resolve',route=>{resolutions++;return route.abort()})
    await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f/watch?episode=1')
    const cards=page.locator('.episode-cards')
    await expect(cards.getByText('Opening episode')).toBeVisible()
    await expect(cards.getByText('Second episode')).toBeVisible()
    await expect(cards.getByRole('link')).toHaveCount(0)
    await expect(page.locator('video')).toHaveCount(0)
    expect(resolutions).toBe(0)
  })
}

test('partial inventory keeps playable controls and lists the other episodes separately',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  await page.route('**/api/v1/anime/*/episodes',route=>route.fulfill({json:{
    data:['1','2','3'].map(key=>({key,label:key,kind:'regular',title:'Title '+key}))
  }}))
  await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f/watch?episode=1')
  await expect(page.locator('.watch-cards li')).toHaveCount(2)
  await expect(page.getByRole('link',{name:'Play episode 2'})).toBeVisible()
  await expect(page.locator('.episode-cards')).toContainText('Title 3')
  await expect(page.getByRole('link',{name:'Play episode 3'})).toHaveCount(0)
})
