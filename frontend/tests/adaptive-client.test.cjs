const {test,beforeEach,afterEach}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const root=path.resolve(__dirname,'../src')
global.window=new EventTarget()
const client=require(path.join(root,'shared/api/client.ts'))
const adaptive=require(path.join(root,'features/recommendations/adaptive-client.ts'))
const original=global.fetch
beforeEach(()=>{
  client.setBackendReady(true)
  client.setTokenProvider(async()=>({token:'synthetic-local-token',userId:'owner-A'}))
  global.fetch=async()=>{throw Error('Unexpected external request')}
})
afterEach(()=>{global.fetch=original})

test('adaptive feature flag is explicit opt-in, not implicitly enabled',()=>{
  delete global.__ALCOR_TEST_ENV__.VITE_ADAPTIVE_ENABLED
  assert.equal(adaptive.adaptiveEnabled(),false)
  global.__ALCOR_TEST_ENV__.VITE_ADAPTIVE_ENABLED='true'
  assert.equal(adaptive.adaptiveEnabled(),true)
})
test('status uses current owner credentials and no provider request',async()=>{
  global.fetch=async(url,options)=>{
    assert.equal(url,'/api/v1/me/adaptive/anime')
    assert.equal(options.headers.get('Authorization'),'Bearer synthetic-local-token')
    return Response.json({available:true,status:'insufficient',covered_ratings:2})
  }
  assert.equal((await adaptive.readAdaptiveStatus('owner-A','anime')).covered_ratings,2)
})
test('consent writes versioned agreement, never a model or fake rating',async()=>{
  global.fetch=async(url,options)=>{
    assert.equal(url,'/api/v1/me/adaptive/manga');assert.equal(options.method,'PUT')
    assert.deepEqual(JSON.parse(options.body),{enabled:true,expected_version:0,acknowledge_rating_use:true})
    return Response.json({available:true,enabled:true,status:'pending'})
  }
  assert.equal((await adaptive.writeAdaptiveControl('owner-A','manga',{enabled:true,expected_version:0,acknowledge_rating_use:true})).status,'pending')
})
test('rank preserves signed cursor and history mode without sending personal history',async()=>{
  global.fetch=async(url,options)=>{
    assert.equal(url,'/api/v1/me/adaptive/rank');assert.equal(options.method,'POST')
    assert.deepEqual(JSON.parse(options.body),{media_type:'anime',mode:'new_to_me',cursor:'signed-fixture'})
    return Response.json({status:'ready',items:[]})
  }
  assert.deepEqual((await adaptive.readAdaptivePage('owner-A',{media_type:'anime',mode:'new_to_me',cursor:'signed-fixture'})).items,[])
})
test('rebuild is explicit and versioned',async()=>{
  global.fetch=async(url,options)=>{
    assert.equal(url,'/api/v1/me/adaptive/anime/rebuild')
    assert.deepEqual(JSON.parse(options.body),{expected_version:7})
    return Response.json({status:'pending'})
  }
  assert.equal((await adaptive.rebuildAdaptive('owner-A','anime',7)).status,'pending')
})
test('account changes reject late learned recommendations',async()=>{
  global.fetch=async()=>{
    client.setTokenProvider(async()=>({token:'other',userId:'owner-B'}))
    return Response.json({status:'ready',items:[]})
  }
  await assert.rejects(adaptive.readAdaptivePage('owner-A',{media_type:'anime'}),{code:'UNAUTHORIZED'})
})
test('rank failure does not become an empty successful personalized page',async()=>{
  let count=0
  global.fetch=async()=>{count++;return Response.json({error:{code:'ADAPTIVE_UNAVAILABLE'}},{status:503})}
  await assert.rejects(adaptive.readAdaptivePage('owner-A',{media_type:'anime'}),{code:'ADAPTIVE_UNAVAILABLE'})
  assert.equal(count,1)
})
