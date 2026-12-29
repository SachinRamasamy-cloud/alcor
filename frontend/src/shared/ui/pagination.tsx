import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { t } from '../content'

type Props = {
  page: number; totalPages?: number | null; hasNext?: boolean; busy?: boolean
  availablePages?: number[]; onChange: (page: number) => void
}

export function Pagination({ page, totalPages, hasNext = false, busy = false, availablePages, onChange }: Props) {
  const total = totalPages == null ? null : Math.max(1, totalPages)
  if (page <= 1 && (total === 1 || (!total && !hasNext))) return null
  const canVisit = (target: number) => target >= 1 && (!total || target <= total) && (!availablePages || availablePages.includes(target))
  const visit = (target: number) => { if (!busy && target !== page && canVisit(target)) onChange(target) }
  const window = total ? [1, page - 1, page, page + 1, total].filter(n => n >= 1 && n <= total) : availablePages ?? [page - 1, page, ...(hasNext ? [page + 1] : [])]
  const pages = [...new Set(window)].sort((a,b)=>a-b)
  return <nav className="pagination-control" aria-label={t('pagination.navigation')}>
    <div className="pagination-buttons">
      <button type="button" className="page-button page-icon-button" disabled={busy || page === 1} onClick={()=>visit(1)} aria-label={t('pagination.first')} title={t('pagination.first')}><ChevronsLeft size={16} aria-hidden="true"/></button>
      <button type="button" className="page-button page-icon-button" disabled={busy || !canVisit(page-1)} onClick={()=>visit(page-1)} aria-label={t('pagination.previous')} title={t('pagination.previous')}><ChevronLeft size={16} aria-hidden="true"/></button>
      <div className="pagination-numbers">{pages.flatMap((number,index)=>[
        ...(index && number-pages[index-1]>1 ? [<span className="page-ellipsis" aria-hidden="true" key={`gap-${number}`}>…</span>] : []),
        <button type="button" className={`page-button page-number${page===number?' selected':''}`} key={number} aria-label={t('pagination.goTo',{page:number})} aria-current={page===number?'page':undefined} disabled={busy || !canVisit(number)} onClick={()=>visit(number)}>{number}</button>,
      ])}</div>
      <button type="button" className="page-button page-icon-button" disabled={busy || (total ? page>=total : !hasNext) || !canVisit(page+1)} onClick={()=>visit(page+1)} aria-label={t('pagination.next')} title={t('pagination.next')}><ChevronRight size={16} aria-hidden="true"/></button>
      {total && <button type="button" className="page-button page-icon-button" disabled={busy || page>=total} onClick={()=>visit(total)} aria-label={t('pagination.last')} title={t('pagination.last')}><ChevronsRight size={16} aria-hidden="true"/></button>}
    </div>
  </nav>
}
