import {expect,it} from 'vitest'
import {floatingHeader,remember,readRecent} from './navigation'

it('keeps the current state in the hysteresis zone',()=>{
  expect([0,81,60,42,39].reduce<boolean[]>((a,y)=>[...a,floatingHeader(y,!!a.at(-1))],[])).toEqual([false,true,true,true,false])
})
it('contains bad stored data and truncates the session history',()=>{
  expect(readRecent('{')).toEqual([])
  expect(readRecent('["a",null,{}]')).toEqual(['a'])
  expect(remember(['one','two','three','four','five'],'TWO')).toEqual(['TWO','one','three','four','five'])
})
