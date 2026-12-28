import type {CandidateStateResponse} from './candidate-state'

// Produce the current account overlay from the exact requested references.
export function candidateResponse(options:RequestInit|undefined,completed:number[]=[],version=1){
  const {candidates}=JSON.parse(String(options?.body)) as {candidates:Array<{namespace:'anilist';media_type:'anime'|'manga';external_id:string}>}
  const body:CandidateStateResponse={preferences_version:version,include_planned:true,items:candidates.map(ref=>{
    const done=completed.includes(Number(ref.external_id))
    return {...ref,source_key:'anilist:'+ref.media_type+':'+ref.external_id,
      canonical_id:done?'00000000-0000-4000-8000-'+ref.external_id.padStart(12,'0'):null,
      resolution:done?'known':'unrecorded',personal_history:done?'recorded':'unrecorded',
      library_status:done?'completed':null,ever_completed:done?true:null,library_version:done?1:null,
      removed:false,dismissed:false,feedback_version:0,feedback_updated_at:null,feedback_context:null,
      include:!done,reasons:done?['EVER_COMPLETED']:[]}
  })}
  return new Response(JSON.stringify(body))
}
