import type {Media} from '../../shared/api/client'

export function trailerSource(media:Media,approved=import.meta.env.VITE_TRAILER_TITLES??''){
  const {trailer,id}=media
  const embed=trailer?.site?.toLowerCase()==='youtube' && /^[\w-]{11}$/.test(trailer.id)
    ? 'https://www.youtube-nocookie.com/embed/'+trailer.id : null
  // Preview assets are explicitly provisioned by the operator, never a feed-supplied URL.
  const direct=/^(anilist|mal)-[1-9]\d*$/.test(id)&&approved.split(',').some((key:string)=>key.trim()===id)
    ? '/trailers/'+id+'.mp4' : null
  return embed||direct?{embed,direct}:null
}
