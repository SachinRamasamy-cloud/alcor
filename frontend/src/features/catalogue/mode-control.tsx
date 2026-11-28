import {useSearchParams} from 'react-router-dom'
import {useAuth} from '../../shared/auth'
import {SelectMenu} from '../../shared/ui/select-menu'
import {t} from '../../shared/content'
import type {DiscoveryMode} from './policy'

export function DiscoveryModeControl({mode,compact=false,iconOnly=false,onSelected}:{mode:DiscoveryMode;compact?:boolean;iconOnly?:boolean;onSelected?:()=>void}){
  const {userId}=useAuth(),[,setParams]=useSearchParams()
  if(!userId)return null
  return <div className={compact?'discovery-nav-control':'personal-toolbar'}><SelectMenu label={t('discovery.mode')} placeholder={t('discovery.newToMe')} multiple={false} compact={compact}
    triggerIcon={iconOnly?<img src="/brand/alcor-mark.png" className="discovery-brand-icon" width={24} height={24} alt="" aria-hidden="true"/>:undefined}
    options={(['all','hide_watched','new_to_me'] as const).map(value=>({value,label:t(value==='all'?'discovery.all':value==='hide_watched'?'discovery.hideWatched':'discovery.newToMe')}))}
    values={[mode]} onChange={values=>{const value=values[0];if(value){setParams(previous=>{const next=new URLSearchParams(previous);next.set('mode',value);next.delete('page');next.delete('cursor');return next});onSelected?.()}}}/>
  </div>
}
