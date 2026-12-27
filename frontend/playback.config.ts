import {defineConfig} from '@playwright/test'
const python=process.platform==='win32'?'.venv\\Scripts\\python.exe':'.venv/bin/python'
export default defineConfig({
  testDir:'./tests/playback',
  use:{baseURL:'http://127.0.0.1:5187'},
  webServer:[
    {command:'cd ../backend && '+python+' ../scripts/playback_test_server.py',env:{PYTHONPATH:'.'},url:'http://127.0.0.1:8017/api/v1/playback/health'},
    {command:'npm run dev -- --mode playback-test --port 5187 --strictPort',url:'http://127.0.0.1:5187',
      env:{VITE_PLAYBACK_ENABLED:'true',VITE_PLAYBACK_HISTORY_ENABLED:'true',VITE_API_BASE_URL:'',VITE_SUPABASE_URL:'https://playback.invalid',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'}}
  ]
})
