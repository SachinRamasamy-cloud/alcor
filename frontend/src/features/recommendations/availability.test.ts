import {expect,it} from 'vitest'
import {listedFirst} from './availability'

it('keeps unknowns, stable order, and original data',()=>{
  const input=[1,2,3,4].map(id=>({media:{media_type:'anime',id:'anilist-'+id}}))
  expect(listedFirst(input,new Set([4,2]))).toEqual([input[1],input[3],input[0],input[2]])
  expect(input[0].media.id).toBe('anilist-1')
  expect(listedFirst(input,new Set())).toEqual(input)
})
