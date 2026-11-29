import {api} from '../../shared/api/client'
import type {AdaptiveControlWrite, AdaptivePage, AdaptiveRankRequest, AdaptiveStatus} from './adaptive-schema'

export type AdaptiveMediaType = 'anime' | 'manga'
export function adaptiveEnabled(){return import.meta.env.VITE_ADAPTIVE_ENABLED==='true'}

export function readAdaptiveStatus(owner:string,type:AdaptiveMediaType,signal?:AbortSignal){
  return api<AdaptiveStatus>(`/me/adaptive/${type}`,{accountId:owner,signal})
}
export function writeAdaptiveControl(owner:string,type:AdaptiveMediaType,body:AdaptiveControlWrite){
  return api<AdaptiveStatus>(`/me/adaptive/${type}`,{accountId:owner,method:'PUT',body:JSON.stringify(body)})
}
export function readAdaptivePage(owner:string,body:AdaptiveRankRequest,signal?:AbortSignal){
  return api<AdaptivePage>('/me/adaptive/rank',{accountId:owner,signal,method:'POST',body:JSON.stringify(body)})
}
export function rebuildAdaptive(owner:string,type:AdaptiveMediaType,expectedVersion:number){
  return api<AdaptiveStatus>(`/me/adaptive/${type}/rebuild`,{accountId:owner,method:'POST',body:JSON.stringify({expected_version:expectedVersion})})
}
