import {ApiError} from './client'

// Only for idempotent account reads. BackendProvider owns connection recovery.
export function retryAccountRead(failures:number,error:Error){
  return failures===0&&error instanceof ApiError&&error.retryAfterSeconds===undefined&&
    ['BACKEND_WAKING','LIMITER_UNAVAILABLE'].every(code=>error.code!==code)&&
    [500,503].includes(error.status)
}
