import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {expect,test} from '@playwright/test'

test('Video.js plays and seeks a cross-origin DASH stream',async({page},info)=>{
  const dir=info.outputPath('dash')
  mkdirSync(dir,{recursive:true})
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=10',
    '-t','12','-c:v','libx264','-g','20','-seg_duration','2','-f','dash','index.mpd'],{cwd:dir})
  const url='https://cdn.example/index.mpd'
  await page.route('https://**/*',route=>route.abort())
  await page.route('https://cdn.example/*',route=>{
    const name=new URL(route.request().url()).pathname.slice(1)
    if(!/^[a-zA-Z0-9-]+\.(mpd|m4s)$/.test(name))return route.abort()
    return route.fulfill({path:info.outputPath('dash',name),
      headers:{'Access-Control-Allow-Origin':'*'},
      contentType:name.endsWith('.mpd')?'application/dash+xml':'video/mp4'})
  })
  await page.route('**/playback/resolve',route=>route.fulfill({json:{
    sources:[{url,type:'application/dash+xml',audio:'ja',quality:'Auto'}],subtitles:[]
  }}))
  await page.goto('/anime/76aaad3c-0eb9-5e5c-a47c-d190a2b1300f/watch?episode=1')
  const video=page.locator('video')
  await page.locator('.vjs-big-play-button').click()
  await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(0)
  await video.evaluate(v=>{v.currentTime=8})
  await expect.poll(()=>video.evaluate(v=>v.currentTime)).toBeGreaterThan(8)
})
