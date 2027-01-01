import {expect,it} from 'vitest'
import {ApiError} from './client'
import {retryAccountRead} from './read-retry'

it('retries only one transient read and respects provider backoff',()=>{
  expect(retryAccountRead(0,new ApiError(503,'UPSTREAM_UNAVAILABLE'))).toBe(true)
  expect(retryAccountRead(1,new ApiError(503,'UPSTREAM_UNAVAILABLE'))).toBe(false)
  for(const status of [401,403,422,429])expect(retryAccountRead(0,new ApiError(status,'UNKNOWN'))).toBe(false)
  expect(retryAccountRead(0,new ApiError(503,'UNKNOWN',undefined,60))).toBe(false)
})
