import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  BookOpen,
  ChevronDown,
  Database,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCircle,
  X,
  Zap,
  BrainCircuit,
} from 'lucide-react'
import Brand from './Brand.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useTheme } from '../context/ThemeContext.jsx'
import { classNames } from '../lib/format.js'

const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/datasets', label: 'Datasets', icon: Database },
      { to: '/train', label: 'Train Model', icon: Sparkles },
      { to: '/models', label: 'Models', icon: BrainCircuit },
      { to: '/predict', label: 'Predict', icon: Zap },
      { to: '/history', label: 'History', icon: History },
      { to: '/reports', label: 'Reports', icon: FileText },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/profile', label: 'Profile & API', icon: UserCircle },
    ],
  },
]

const PAGE_TITLES = [
  ['/datasets/', 'Dataset details'],
  ['/datasets', 'Datasets'],
  ['/train', 'Train Model'],
  ['/models/', 'Model performance'],
  ['/models', 'Models'],
  ['/predict', 'Predict'],
  ['/history', 'Prediction history'],
  ['/reports', 'Reports'],
  ['/profile', 'Profile & API'],
  ['/admin', 'Administration'],
  ['/', 'Dashboard'],
]

function pageTitle(pathname) {
  return PAGE_TITLES.find(([prefix]) => (prefix === '/' ? pathname === '/' : pathname.startsWith(prefix)))?.[1] || 'AIPulse'
}

function SidebarContent({ onNavigate }) {
  const { user } = useAuth()
  const location = useLocation()
  const groups = NAV_GROUPS.map((group) => ({ ...group, items: [...group.items] }))
  if (user?.role === 'admin') {
    groups[1].items.push({ to: '/admin', label: 'Admin Panel', icon: ShieldCheck })
  }
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 flex-shrink-0 items-center px-5">
        <Link to="/" onClick={onNavigate} aria-label="AIPulse Analytics home">
          <Brand />
        </Link>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">{group.label}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon
                const active = item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
                return (
                  <NavLink key={item.to} to={item.to} end={item.end} onClick={onNavigate} className={classNames('sidebar-link', active && 'sidebar-link-active')}>
                    <Icon className="h-[18px] w-[18px] flex-shrink-0" />
                    <span>{item.label}</span>
                    {item.to === '/predict' ? <span className="ml-auto rounded-md bg-teal-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-teal-700 dark:bg-teal-500/10 dark:text-teal-300">Live</span> : null}
                  </NavLink>
                )
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="flex-shrink-0 p-4">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 via-brand-700 to-slate-900 p-4 text-white shadow-lg shadow-brand-900/20">
          <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/10 blur-xl" />
          <div className="pointer-events-none absolute -bottom-10 -left-6 h-24 w-24 rounded-full bg-teal-400/20 blur-xl" />
          <div className="relative">
            <div className="mb-2.5 grid h-8 w-8 place-items-center rounded-lg bg-white/15">
              <Zap className="h-4 w-4" />
            </div>
            <p className="font-display text-sm font-bold">From data to decision</p>
            <p className="mt-1 text-[11px] leading-relaxed text-white/70">Run a prediction with your saved model in seconds.</p>
            <Link to="/predict" onClick={onNavigate} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-brand-700 transition hover:bg-brand-50">
              Open Predict <Zap className="h-3 w-3" />
            </Link>
          </div>
        </div>
        <p className="mt-3 px-1 text-center text-[10px] text-slate-400 dark:text-slate-600">v1.0 · Built for responsible ML</p>
      </div>
    </div>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  const location = useLocation()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)

  useEffect(() => {
    setMobileOpen(false)
    setMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!menuOpen) return undefined
    const handler = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [menuOpen])

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const initials = (user?.full_name || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] border-r border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-950 lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] animate-fade-in border-r border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close navigation">
              <X className="h-5 w-5" />
            </button>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/85 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden" aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="hidden text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400 sm:block">AIPulse workspace</p>
              <h2 className="truncate font-display text-[15px] font-bold text-slate-800 dark:text-slate-100">{pageTitle(location.pathname)}</h2>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="mr-1 hidden items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300 md:inline-flex">
              <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" /></span>
              Engine online
            </span>
            <a href="/docs" target="_blank" rel="noreferrer" className="hidden items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:inline-flex" title="Open API documentation">
              <BookOpen className="h-4 w-4" /> API docs
            </a>
            <button type="button" onClick={toggleTheme} className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100" aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} title={isDark ? 'Light mode' : 'Dark mode'}>
              {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
            <div className="relative" ref={menuRef}>
              <button type="button" onClick={() => setMenuOpen((open) => !open)} className="flex items-center gap-2 rounded-xl border border-transparent p-1 pr-1.5 transition hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800/60" aria-expanded={menuOpen} aria-haspopup="menu">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-teal-500 text-xs font-bold text-white shadow-sm">{initials || 'U'}</span>
                <span className="hidden max-w-[120px] truncate text-left text-xs font-semibold text-slate-700 dark:text-slate-200 sm:block">{user?.full_name}</span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
              </button>
              {menuOpen ? (
                <div className="absolute right-0 top-[calc(100%+8px)] w-64 animate-fade-in overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900" role="menu">
                  <div className="border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{user?.full_name}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user?.email}</p>
                    <span className={classNames('chip mt-2 ring-1 ring-inset', user?.role === 'admin' ? 'bg-violet-50 text-violet-700 ring-violet-600/10 dark:bg-violet-500/10 dark:text-violet-300' : 'bg-slate-100 text-slate-600 ring-slate-500/10 dark:bg-slate-800 dark:text-slate-300')}>
                      {user?.role === 'admin' ? 'Administrator' : 'Analyst'}
                    </span>
                  </div>
                  <div className="p-1.5">
                    <Link to="/profile" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800" role="menuitem">
                      <UserCircle className="h-4 w-4" /> Profile & API access
                    </Link>
                    {user?.role === 'admin' ? (
                      <Link to="/admin" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800" role="menuitem">
                        <ShieldCheck className="h-4 w-4" /> Admin panel
                      </Link>
                    ) : null}
                    <button type="button" onClick={handleLogout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10" role="menuitem">
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
          <footer className="mt-12 flex flex-col items-center justify-between gap-2 border-t border-slate-200/70 pt-5 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500 sm:flex-row">
            <span className="flex items-center gap-1.5"><Activity className="h-3.5 w-3.5" /> AIPulse Analytics · Machine learning results are estimates, not guarantees.</span>
            <span>Built with FastAPI, scikit-learn &amp; React</span>
          </footer>
        </main>
      </div>
    </div>
  )
}
