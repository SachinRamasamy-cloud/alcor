const {test} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const c = require(path.join(process.env.ALCOR_CORE_BUILD, 'index.js'))
const media = (id, type='anime', overrides={}) => ({id:`anilist-${id}`,media_type:type,source_ids:{anilist:String(id)},genres:['Fantasy'],...overrides})
const item = (id, type='anime', overrides={}) => ({media:media(id,type,overrides),origins:[],ratings:{}})
const window = (start, count, more=false) => ({items:Array.from({length:count},(_,i)=>item(start+i)),hasMore:more})
const params = (values={}) => new URLSearchParams(values)
const uuid = n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`

test('independent five-title oracle consumes authoritative eligibility',()=>{
  const w=window(1,5),states=w.items.map((it,i)=>({source_key:c.providerKey(it.media),include:[2,3].includes(i),canonical_id:null}))
  const over=c.applyCandidateState(w,states)
  assert.deepEqual(c.assemblePage([over],{filters:params()}).items.map(i=>i.media.id),['anilist-3','anilist-4'])
  assert.equal(w.items[0].media.canonical_id,undefined)
})
test('known canonical aliases deduplicate even when provider keys differ',()=>{
  const w=window(1,2),states=w.items.map(it=>({source_key:c.providerKey(it.media),include:true,canonical_id:uuid(1)}))
  const over=c.applyCandidateState(w,states)
  assert.equal(c.assemblePage([over],{filters:params()}).items.length,1)
})
test('missing state fails closed rather than claiming unrecorded',()=>{
  assert.throws(()=>c.applyCandidateState(window(1,2),[]),{code:'PERSONAL_STATE_UNAVAILABLE'})
})
test('duplicate private state fails closed',()=>{
  const state={source_key:'anilist:anime:1',include:true,canonical_id:null}
  assert.throws(()=>c.applyCandidateState(window(1,1),[state,state]),{code:'IDENTITY_CONFLICT'})
})
test('media namespaces never merge anime and manga numeric identities',()=>{
  assert.equal(c.sameTitle(media(1),media(1,'manga')),false)
  assert.notEqual(c.titleIdentity(media(1)),c.titleIdentity(media(1,'manga')))
})
test('safe MAL aliases match without title-string inference',()=>{
  assert.equal(c.sameTitle(media(1,'anime',{source_ids:{anilist:'1',mal:'10'}}),media(2,'anime',{source_ids:{anilist:'2',mal:'10'}})),true)
  assert.equal(c.sameTitle(media(1,'anime',{title:'Same'}),media(2,'anime',{title:'Same'})),false)
})
for(const id of ['0','-1','01','1.5','2147483648']) test(`invalid source identity ${id}`,()=>{
  assert.throws(()=>c.sourceKey('anilist','anime',id),{code:'IDENTITY_CONFLICT'})
})
test('round robin preserves provider order and all originating evidence',()=>{
  const a={...item(1),origins:[{anilistId:101,title:'A'}],ratings:{101:12}}
  const b={...item(1),origins:[{anilistId:102,title:'B'}],ratings:{102:5}}
  const w=[{items:[a,item(2)],hasMore:true,nextSeeds:[101]},{items:[b,item(3)],hasMore:false,nextSeeds:[]}]
  const result=c.mergeRecommendationWindows(w)
  assert.deepEqual(result.items.map(i=>i.media.id),['anilist-1','anilist-2','anilist-3'])
  assert.deepEqual(result.items[0].origins.map(o=>o.anilistId),[101,102])
  assert.deepEqual(result.items[0].ratings,{101:12,102:5})
  assert.equal(a.origins.length,1);assert.deepEqual(a.ratings,{101:12})
  assert.deepEqual(result.nextSeeds,[101])
})
test('bridge aliases coalesce into the earliest group',()=>{
  const a=item(1,'anime',{id:'mal-10',source_ids:{mal:'10'}})
  const b=item(2)
  const bridge=item(2,'anime',{source_ids:{anilist:'2',mal:'10'}})
  assert.equal(c.mergeRecommendationWindows([{items:[a,b,bridge],hasMore:false}]).items.length,1)
})
test('conflicting canonical IDs cannot merge via a shared alias',()=>{
  const a=item(1,'anime',{id:uuid(1)}),b=item(1,'anime',{id:uuid(2)})
  assert.throws(()=>c.mergeRecommendationWindows([{items:[a,b],hasMore:false}]),{code:'IDENTITY_CONFLICT'})
})
test('seeds cannot recommend themselves',()=>{
  const result=c.assemblePage([{window:window(1,3)}],{filters:params(),knownFavorites:[media(2)]})
  assert.deepEqual(result.items.map(i=>i.media.id),['anilist-1','anilist-3'])
})
test('strict exclusions beat positive genre selection',()=>{
  assert.equal(c.matchesFeed(media(1),params({include_genres:'Fantasy',exclude_genres:'Fantasy'})),false)
})
test('unknown numeric metadata is not zero',()=>{
  assert.equal(c.matchesFeed(media(1),params({units_max:'12'})),false)
  assert.equal(c.matchesFeed(media(1),params({score_min:'0'})),false)
  assert.equal(c.matchesFeed(media(1,'anime',{total_units:12,score:0}),params({units_max:'12',score_min:'0'})),true)
})
for(const [key,value] of [['units_max',''],['units_max','oops'],['score_max','Infinity']]) test(`bad numeric bound ${key}:${value}`,()=>{
  assert.equal(c.matchesFeed(media(1,'anime',{total_units:12,score:7}),params({[key]:value})),false)
})
test('OR within fields, AND across fields, Unicode normalization',()=>{
  const p=new URLSearchParams('genre_match=any&include_genres=Fantasy&include_genres=Drama&format=TV&format=OVA&studio=STUDIO+A')
  assert.equal(c.matchesFeed(media(1,'anime',{format:'OVA',studios:['Studio A']}),p),true)
  assert.equal(c.matchesFeed(media(1,'anime',{format:'Movie',studios:['Studio A']}),p),false)
})
test('page boundary preserves every unread candidate exactly once',()=>{
  const first=c.assemblePage([{window:window(1,50)}],{filters:params()})
  assert.equal(first.items.length,24);assert.equal(first.next.offset,24)
  const second=c.assemblePage([{window:first.next.window}],{filters:params(),cursor:first.next})
  const third=c.assemblePage([{window:second.next.window}],{filters:params(),cursor:second.next})
  assert.deepEqual([...first.items,...second.items,...third.items].map(i=>i.media.id),Array.from({length:50},(_,i)=>`anilist-${i+1}`))
  assert.equal(third.hasMore,false);assert.equal(third.next,null)
})
test('zero eligible first window does not falsely exhaust upstream',()=>{
  const w=window(1,24,true),excluded=new Set(w.items.map(i=>c.providerKey(i.media)))
  const result=c.assemblePage([{window:w,excluded},{window:window(25,1,false)}],{filters:params()})
  assert.deepEqual(result.items.map(i=>i.media.id),['anilist-25']);assert.equal(result.hasMore,false)
})
test('three source windows stop honestly without watched fallback',()=>{
  const windows=[window(1,24,true),window(25,24,true),window(49,24,true)]
  const result=c.assemblePage(windows.map(w=>({window:w,excluded:new Set(w.items.map(i=>c.providerKey(i.media)))})),{filters:params()})
  assert.equal(result.items.length,0);assert.equal(result.limited,true);assert.equal(result.hasMore,true);assert.equal(result.next.page,4)
})
test('source exhausted with no eligible content has no continuation',()=>{
  const w=window(1,2),result=c.assemblePage([{window:w,excluded:new Set(w.items.map(i=>c.providerKey(i.media)))}],{filters:params()})
  assert.equal(result.hasMore,false);assert.equal(result.limited,false);assert.equal(result.items.length,0)
})
test('deduplication persists across source pages',()=>{
  const first=c.assemblePage([{window:window(1,24,true)}],{filters:params()})
  const next=c.assemblePage([{window:window(20,10)}],{filters:params(),cursor:first.next})
  assert.deepEqual(next.items.map(i=>i.media.id),['anilist-25','anilist-26','anilist-27','anilist-28','anilist-29'])
})
test('unread cached window is rechecked against current personal state',()=>{
  const first=c.assemblePage([{window:window(1,30)}],{filters:params()})
  const over=c.applyCandidateState(first.next.window,first.next.window.items.map(it=>({source_key:c.providerKey(it.media),include:it.media.id!=='anilist-25',canonical_id:null})))
  const next=c.assemblePage([over],{filters:params(),cursor:first.next})
  assert.deepEqual(next.items.map(i=>i.media.id),['anilist-26','anilist-27','anilist-28','anilist-29','anilist-30'])
})
for(const patch of [{page:0},{page:10001},{offset:73},{offset:1},{algorithm:'old'},{seen:['x'.repeat(181)]},{seen:Array(4097).fill('x')},{activeSeeds:[1,1]}]) test(`invalid cursor ${JSON.stringify(patch).slice(0,70)}`,()=>{
  assert.throws(()=>c.validateCursor({algorithm:c.ALGORITHM_VERSION,page:1,offset:0,seen:[],...patch}),{code:'INVALID_CURSOR'})
})
test('source windows have an enforced size and scan budget',()=>{
  assert.throws(()=>c.assemblePage([{window:window(1,73)}],{filters:params()}),{code:'UPSTREAM_UNAVAILABLE'})
  assert.throws(()=>c.assemblePage(Array(4).fill({window:window(1,1)}),{filters:params()}),{code:'UPSTREAM_UNAVAILABLE'})
})
test('context is stable for equivalent filter order but account/version isolated',()=>{
  const base={owner:'A',kind:'favorites',type:'anime',mode:'new_to_me',filters:new URLSearchParams('genre=B&genre=A'),seeds:['seed1'],preferenceVersion:1,favoriteVersion:1}
  assert.equal(c.contextFingerprint(base),c.contextFingerprint({...base,filters:new URLSearchParams('genre=A&genre=B')}))
  for(const patch of [{owner:'B'},{preferenceVersion:2},{favoriteVersion:2},{seeds:['seed2']},{mode:'all'}]) assert.notEqual(c.contextFingerprint(base),c.contextFingerprint({...base,...patch}))
})
test('invalid context seed budget is rejected',()=>{
  assert.throws(()=>c.contextFingerprint({owner:null,kind:'similar',type:'anime',mode:'all',filters:params(),seeds:['1','2','3','4'],preferenceVersion:0,favoriteVersion:0}),{code:'INVALID_CURSOR'})
})

test('only >=50% continuously visible for 1000ms is an impression',()=>{
  const gate=new c.ExposureVisibilityGate()
  assert.equal(gate.sample(.49,true,0),false)
  assert.equal(gate.remaining(0),null)
  assert.equal(gate.sample(.5,true,10),false)
  assert.equal(gate.remaining(510),500)
  assert.equal(gate.sample(.5,true,1009),false)
  assert.equal(gate.sample(.5,true,1010),true)
  assert.equal(gate.sample(1,true,5000),false)
})
test('hidden tab and interrupted visibility reset the continuous dwell',()=>{
  const gate=new c.ExposureVisibilityGate()
  gate.sample(1,true,0);gate.sample(1,false,900)
  assert.equal(gate.remaining(900),null)
  assert.equal(gate.sample(1,true,1000),false)
  assert.equal(gate.sample(.49,true,1900),false)
  assert.equal(gate.sample(.5,true,2000),false)
  assert.equal(gate.sample(.5,true,2999),false)
  assert.equal(gate.sample(.5,true,3000),true)
})
test('visibility invalid measurements and clock reset do not qualify',()=>{
  const gate=new c.ExposureVisibilityGate()
  gate.sample(1,true,1000)
  assert.equal(gate.sample(1,true,500),false)
  assert.equal(gate.sample(NaN,true,2000),false)
  assert.equal(gate.sample(2,true,3000),false)
  assert.equal(gate.remaining(3000),null)
  gate.reset();gate.sample(.5,true,4000)
  assert.equal(gate.sample(.5,true,5000),true)
})
