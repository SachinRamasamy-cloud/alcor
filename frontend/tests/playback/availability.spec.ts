import {test,expect} from '@playwright/test'

for(const status of [200,503]){
  test('anime playback can recover from inventory status '+status,async({page})=>{
    await page.route('https://**/*',route=>route.abort())
    await page.route('**/playback/media/*/episodes',route=>route.fulfill({status,json:[]}),{times:1})
    await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f')
    const actions=page.locator('.detail-save-actions')
    await expect(actions.getByRole('link',{name:'Play',exact:true})).toHaveCount(0)
    await expect(actions.getByRole('button',{name:'Play',exact:true})).toBeDisabled()
    await expect(actions.getByRole('status')).toHaveText(status===200?'No episodes available to play.':'Unable to check availability.')
    await actions.getByRole('button',{name:'Check again'}).click({timeout:5000})
    await expect(actions.getByRole('link',{name:'Play',exact:true})).toHaveAttribute('href',/watch\?episode=1$/)
  })
}

test('shows availability check until inventory supplies Play',async({page})=>{
  await page.route('https://**/*',route=>route.abort())
  let release!:()=>void
  const gate=new Promise<void>(done=>{release=done})
  await page.route('**/playback/media/*/episodes',async route=>{
    await gate
    await route.continue()
  })
  await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f')
  const actions=page.locator('.detail-save-actions')
  await expect(actions).toContainText('Checking availability...')
  await expect(actions).not.toContainText('Where to watch')
  release()
  await expect(actions.getByRole('link',{name:'Play',exact:true})).toBeVisible()
})
