import {test,expect} from '@playwright/test'

const path='/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f'
test('large inventory can jump to the last episode without resolving sources',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  const data=Array.from({length:1001},(_,i)=>({key:String(i+1),label:String(i+1),kind:'regular',order:i+1}))
  await page.route('**/api/v1/anime/*/episodes',route=>route.fulfill({json:{data}}))
  await page.route('**/playback/media/*/episodes',route=>route.fulfill({json:[{...data[1000],modes:['sub','dub'],released_at:'2001-01-01T00:00:00Z'}]}))
  let resolutions=0
  await page.route('**/playback/resolve',route=>{resolutions++;return route.abort()})
  await page.goto(path)
  await page.locator('#episodes .select-trigger').click()
  await page.getByRole('menuitemradio',{name:/985.*1001/}).click()
  await expect(page.getByRole('link',{name:'Play episode 1001'})).toBeVisible()
  await expect(page.locator('.episode-cards li')).toHaveCount(17)
  await expect(page.locator('.episode-cards')).toContainText('SUB / DUB')
  expect(resolutions).toBe(0)
})
test('failure chooses the same audio and mode on another server and permits explicit dubbing',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  await page.route('**/playback/resolve',async route=>{
    const response=await route.fetch()
    const {sources:[broken,working],subtitles}=await response.json()
    await route.fulfill({json:{subtitles,sources:[
      {...broken,server:'one',mode:'sub'},
      {...working,server:'two',mode:'dub',audio:'en'},
      {...working,server:'three',mode:'sub'}
    ]}})
  })
  await page.goto(path+'/watch?episode=1')
  const button=page.getByRole('button',{name:'Source, audio and quality'})
  await expect(button).toContainText('three')
  await button.click()
  await page.getByRole('menuitemradio',{name:/two.*DUB/}).click()
  await expect(button).toContainText('two')
  await expect.poll(()=>page.locator('video').evaluate(v=>v.readyState)).toBeGreaterThan(0)
})
