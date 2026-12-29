import { Suspense, useEffect, useId, useRef, useState } from 'react'
import { LayoutGroup, m, useReducedMotion } from 'motion/react'
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom'
import { BookOpen, House, Library, Menu, Search, Tv, X } from 'lucide-react'
import {FlyTarget} from '../shared/motion'
import {WishlistTarget} from './wishlist-target'
import {ProfileMenu} from './account-menu'
import { t, type MessageKey } from '../shared/content'
import { useAuth } from '../shared/auth'
import { Footer } from './footer'
import { Button, RouteSkeleton } from '../shared/ui'
import { BackendNotice, useBackend } from '../shared/api/backend'
import {DiscoveryModeControl} from '../features/catalogue/mode-control'
import {useDiscoveryMode} from '../features/catalogue/policy'

import {floatingHeader} from '../features/navigation/navigation'
import '../features/navigation/navigation.css'

const links: [string, MessageKey, typeof House][] = [['/', 'nav.home',House], ['/anime', 'nav.anime',Tv], ['/manga', 'nav.manga',BookOpen], ['/library', 'nav.library',Library]]
export function Layout() {
  const navigationId=useId(),reducedMotion=useReducedMotion()
  const [menu, setMenu] = useState(false)
  const { requireSignIn, userId } = useAuth()
  const navigation=links
  const location = useLocation()
  const [params]=useSearchParams(),mode=useDiscoveryMode(params,location.pathname==='/search')
  const immersive=location.pathname==='/'||/^\/(anime|manga)\/[^/]+\/?$/.test(location.pathname)
  const isWatch=location.pathname.endsWith('/watch')
  const [floating,setFloating]=useState(false)
  useEffect(()=>{
    if(isWatch){setFloating(false);return}
    const update=()=>setFloating(current=>floatingHeader(window.scrollY,current))
    update()
    window.addEventListener('scroll',update,{passive:true})
    return ()=>window.removeEventListener('scroll',update)
  },[isWatch,location.pathname])
  const discoveryPage=Boolean(userId)&&(['/', '/anime', '/manga', '/discover', '/search', '/recommendations'].includes(location.pathname)||/^\/(anime|manga)\/[^/]+$/.test(location.pathname))
  const { ready } = useBackend()
  const privatePage = /^\/(library|wishlist|collections|history|statistics|profile|settings|setup|auth)(\/|$)/.test(location.pathname)
  const main = useRef<HTMLElement>(null)
  const menuToggle=useRef<HTMLButtonElement>(null)
  useEffect(() => { main.current?.focus({ preventScroll: true }); window.scrollTo(0, 0) }, [location.pathname])
  return <><a className="skip-link" href="#main">{t('nav.skip')}</a>
    <header className="site-header" data-overlay={immersive} data-surface={immersive?'dark':'light'} data-expanded={!isWatch&&!floating&&!menu} data-watch={isWatch}><div className="shell header-inner">
      <Link to="/" className="wordmark navbar-brand" aria-label={t('brand')}><img src="/brand/alcor-mark.png" className="brand-mark" alt="" width={44} height={44}/></Link>
      <div className="header-options"><LayoutGroup id={`${navigationId}-desktop`}><nav className="desktop-nav" aria-label={t('nav.menu')}>{navigation.map(([to, key, Icon]) => <NavLink key={to} to={to} end={to === '/'}>{({isActive})=><>{isActive&&<m.span layoutId="active-tab" className="nav-active-background" aria-hidden="true" initial={false} transition={{duration:reducedMotion?0:.24,ease:'easeInOut'}}/>}<span className="nav-label"><Icon className="nav-icon" size={18} aria-hidden="true"/>{to==='/library'?<FlyTarget name="library">{t(key)}</FlyTarget>:t(key)}</span></>}</NavLink>)}</nav></LayoutGroup>
      <div className="header-actions">{discoveryPage&&<div className="header-discovery"><DiscoveryModeControl mode={mode} compact iconOnly/></div>}<NavLink to="/discover" className={({isActive})=>`icon-button${isActive||location.pathname==='/search'?' active':''}`} aria-label={t('nav.search')} title={t('nav.discover')}><Search size={19}/></NavLink>
        <WishlistTarget/>
        {userId?<ProfileMenu/>:<Button variant="secondary" className="sign-in" onClick={() => requireSignIn()}>{t('nav.signIn')}</Button>}
        <button ref={menuToggle} className="icon-button mobile-toggle" aria-label={t(menu ? 'nav.close' : 'nav.menu')} aria-expanded={menu} aria-controls="mobile-nav" onClick={() => setMenu(!menu)}>{menu ? <X size={21} /> : <Menu size={21} />}</button>
      </div></div></div>
      {menu && <LayoutGroup id={`${navigationId}-mobile`}><nav id="mobile-nav" className="mobile-nav shell" aria-label={t('nav.menu')}>{navigation.map(([to, key]) => <NavLink key={to} to={to} end={to === '/'} onClick={() => setMenu(false)}>{({isActive})=><>{isActive&&<m.span layoutId="active-tab" className="nav-active-background" aria-hidden="true" initial={false} transition={{duration:reducedMotion?0:.24,ease:'easeInOut'}}/>}<span className="nav-label">{t(key)}</span></>}</NavLink>)}{discoveryPage&&<div className="mobile-discovery"><span>{t('discovery.mode')}</span><DiscoveryModeControl mode={mode} compact onSelected={()=>{setMenu(false);menuToggle.current?.focus()}}/></div>}</nav></LayoutGroup>}
    </header>
    <BackendNotice />
    <main id="main" ref={main} tabIndex={-1}>{privatePage && userId && !ready ? <RouteSkeleton /> : <Suspense fallback={<RouteSkeleton />}><Outlet /></Suspense>}</main>
    <Footer/>

  </>
}
