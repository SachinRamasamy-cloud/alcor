import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { t } from '../content'

type FeedbackOptions={success?:boolean;reducedMotion?:boolean}
const FeedbackContext = createContext<(message: string, options?:FeedbackOptions) => void>(() => {})
export const useFeedback = () => useContext(FeedbackContext)
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<({text:string;id:number}&FeedbackOptions)|null>(null)
  const sequence=useRef(0),systemReduced=useReducedMotion()
  const [offline, setOffline] = useState(!navigator.onLine)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine)
    window.addEventListener('online', update); window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); clearTimeout(timer.current) }
  }, [])
  const notify = (text: string,options:FeedbackOptions={}) => { clearTimeout(timer.current); setMessage({text,id:++sequence.current,...options}); timer.current = setTimeout(() => setMessage(null), 5000) }
  const reduced=Boolean(systemReduced||message?.reducedMotion)
  return <FeedbackContext.Provider value={notify}>
    {offline && <div role="status" className="notice">{t('warnings.offline')}</div>}{children}
    <div aria-live="polite" aria-atomic="true" className="toast-viewport"><AnimatePresence>{message && <m.div key={message.id} initial={reduced?false:{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={reduced?{duration:0}:{duration:.18}} className={`toast${message.success?' toast-success':''}`}>
      {message.success&&<m.svg className="toast-success-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" initial={reduced?false:{scale:.7}} animate={{scale:1}} transition={{duration:reduced?0:.2}}><circle cx="12" cy="12" r="10" opacity=".4"/><m.path d="m7 12 3 3 7-7" initial={reduced?false:{pathLength:0}} animate={{pathLength:1}} transition={{duration:reduced?0:.3,delay:reduced?0:.1}}/></m.svg>}
      <span>{message.text}</span>
    </m.div>}</AnimatePresence></div>
  </FeedbackContext.Provider>
}
