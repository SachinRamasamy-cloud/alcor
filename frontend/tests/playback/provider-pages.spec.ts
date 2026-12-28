import {expect,test} from '@playwright/test'

test('live provider pages for other anime without local mappings',async({page})=>{
  test.skip(process.env.ALCOR_LIVE_PROVIDERS!=='1','Requires local development stack and public metadata')
  test.setTimeout(120000)
  for(const id of [1535,20,21,16498,154587]){
    await page.goto('http://127.0.0.1:5173/anime/anilist-'+id)
    const panel=page.locator('#providers')
    await expect(panel).toBeVisible({timeout:18000})
    const choice=panel.getByRole('combobox')
    const link=panel.getByRole('link',{name:'Open on Crunchyroll'})
    const first=await link.getAttribute('href')
    expect(first).toMatch(/^https:\/\/www\.crunchyroll\.com\//)
    await choice.selectOption({index:1})
    await expect(link).not.toHaveAttribute('href',first!)
    await expect(link).toHaveAttribute('href',await choice.inputValue())
    console.log(id,await page.locator('h1').first().textContent(),await choice.locator('option').count())
    await page.waitForTimeout(2200)
  }
})
