import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronRight, Info, Loader2, X, XCircle } from 'lucide-react'
import { classNames } from '../lib/format.js'

export function Spinner({ size = 'md', className = '' }) {
  const sizes = { sm: 'h-4 w-4', md: 'h-5 w-5', lg: 'h-8 w-8', xl: 'h-10 w-10' }
  return <Loader2 className={classNames('animate-spin', sizes[size] || sizes.md, className)} aria-hidden="true" />
}

export function Button({ children, variant = 'primary', size = 'md', loading = false, disabled, className = '', type = 'button', icon: Icon, ...props }) {
  const variants = { primary: 'btn-primary', secondary: 'btn-secondary', ghost: 'btn-ghost', danger: 'btn-danger' }
  const sizes = { sm: 'btn-sm', md: '', lg: 'px-5 py-3 text-[15px]' }
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={classNames(variants[variant] || variants.primary, sizes[size] || '', className)}
      {...props}
    >
      {loading ? <Spinner size="sm" /> : Icon ? <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} /> : null}
      {children}
    </button>
  )
}

export function Card({ children, className = '', ...props }) {
  return (
    <div className={classNames('card', className)} {...props}>
      {children}
    </div>
  )
}

const BADGE_TONES = {
  indigo: 'bg-brand-50 text-brand-700 ring-brand-600/10 dark:bg-brand-500/10 dark:text-brand-300 dark:ring-brand-400/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/10 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/20',
  teal: 'bg-teal-50 text-teal-700 ring-teal-600/10 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-400/20',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  amber: 'bg-amber-50 text-amber-700 ring-amber-600/10 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  rose: 'bg-rose-50 text-rose-700 ring-rose-600/10 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/20',
  sky: 'bg-sky-50 text-sky-700 ring-sky-600/10 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/10 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600/30',
}

export function Badge({ children, tone = 'slate', className = '', icon: Icon }) {
  return (
    <span className={classNames('chip ring-1 ring-inset', BADGE_TONES[tone] || BADGE_TONES.slate, className)}>
      {Icon ? <Icon className="h-3 w-3" /> : null}
      {children}
    </span>
  )
}

export function PageHeader({ eyebrow, title, description, actions, backTo, backLabel = 'Back' }) {
  return (
    <div className="mb-6 animate-fade-in">
      {backTo ? (
        <Link to={backTo} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-brand-600 dark:text-slate-400 dark:hover:text-brand-300">
          <ArrowLeft className="h-4 w-4" /> {backLabel}
        </Link>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow ? <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-brand-600 dark:text-brand-400">{eyebrow}</p> : null}
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-[28px]">{title}</h1>
          {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-shrink-0 flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
    </div>
  )
}

const STAT_TONES = {
  indigo: 'bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300',
  teal: 'bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300',
  violet: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300',
  rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300',
}

export function StatCard({ label, value, hint, sub, icon: Icon, tone = 'indigo', to, loading = false, className = '' }) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
          {loading ? <div className="mt-3 h-8 w-24 skeleton" /> : <p className="mt-2 truncate font-display text-[27px] font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white">{value}</p>}
        </div>
        {Icon ? (
          <div className={classNames('grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl', STAT_TONES[tone] || STAT_TONES.indigo)}>
            <Icon className="h-[18px] w-[18px]" />
          </div>
        ) : null}
      </div>
      {loading ? (
        <div className="mt-3 h-4 w-3/4 skeleton" />
      ) : (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          {hint ? <span className="truncate">{hint}</span> : null}
          {to ? <ChevronRight className="h-3.5 w-3.5 flex-shrink-0" /> : null}
        </div>
      )}
      {sub ? <p className="mt-1 truncate text-[11px] text-slate-400 dark:text-slate-500">{sub}</p> : null}
    </>
  )
  const classes = classNames('card group block p-5 transition', to ? 'hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift dark:hover:border-brand-500/30' : '', className)
  return to ? (
    <Link to={to} className={classes}>
      {content}
    </Link>
  ) : (
    <div className={classes}>{content}</div>
  )
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', className = '' }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  if (!open) return null
  const sizes = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl', '2xl': 'max-w-6xl' }
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center overflow-y-auto bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-5" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={classNames('relative my-0 flex max-h-[92vh] w-full animate-fade-in flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:my-6 sm:rounded-2xl', sizes[size] || sizes.md, className)} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Dialog'}>
        {title ? (
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6 sm:py-5">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
              {subtitle ? <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">{subtitle}</p> : null}
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200" aria-label="Close dialog">
              <X className="h-5 w-5" />
            </button>
          </div>
        ) : null}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/40 sm:px-6">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

export function EmptyState({ icon: Icon, title, description, action, className = '' }) {
  return (
    <div className={classNames('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      {Icon ? (
        <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
          <Icon className="h-6 w-6" />
        </div>
      ) : null}
      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{title}</h3>
      {description ? <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">{description}</p> : null}
      {action ? <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">{action}</div> : null}
    </div>
  )
}

export function Tabs({ tabs, active, onChange, className = '' }) {
  return (
    <div className={classNames('flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800', className)} role="tablist">
      {tabs.map((tab) => {
        const Icon = tab.icon
        const selected = active === tab.id
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={classNames(
              'relative flex flex-shrink-0 items-center gap-2 whitespace-nowrap px-3.5 pb-3 pt-2 text-sm font-semibold transition',
              selected ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
            )}
          >
            {Icon ? <Icon className="h-4 w-4" /> : null}
            {tab.label}
            {tab.count !== undefined ? (
              <span className={classNames('rounded-full px-1.5 py-0.5 text-[10px] font-bold', selected ? 'bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400')}>{tab.count}</span>
            ) : null}
            {selected ? <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand-600 dark:bg-brand-400" /> : null}
          </button>
        )
      })}
    </div>
  )
}

export function Toggle({ checked, onChange, label, description, disabled = false }) {
  return (
    <div className="flex items-start justify-between gap-4">
      {label ? (
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{label}</p>
          {description ? <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{description}</p> : null}
        </div>
      ) : null}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label || 'Toggle'}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={classNames(
          'relative mt-0.5 inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25 disabled:opacity-50',
          checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-700',
        )}
      >
        <span className={classNames('inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow transition', checked ? 'translate-x-[23px]' : 'translate-x-[3px]')} />
      </button>
    </div>
  )
}

export function ProgressBar({ value = 0, max = 100, color = 'bg-brand-500', className = '', track = 'bg-slate-100 dark:bg-slate-800' }) {
  const safe = Math.max(0, Math.min(100, max > 0 ? (Number(value) / max) * 100 : 0))
  return (
    <div className={classNames('h-2 w-full overflow-hidden rounded-full', track, className)}>
      <div className={classNames('h-full rounded-full transition-all duration-500', color)} style={{ width: `${safe}%` }} />
    </div>
  )
}

const CALLOUT_TONES = {
  indigo: { wrap: 'border-brand-200/70 bg-brand-50/60 dark:border-brand-500/20 dark:bg-brand-500/[0.07]', icon: 'text-brand-600 dark:text-brand-300', title: 'text-brand-900 dark:text-brand-200' },
  teal: { wrap: 'border-teal-200/70 bg-teal-50/60 dark:border-teal-500/20 dark:bg-teal-500/[0.07]', icon: 'text-teal-600 dark:text-teal-300', title: 'text-teal-900 dark:text-teal-200' },
  amber: { wrap: 'border-amber-200/80 bg-amber-50/70 dark:border-amber-500/20 dark:bg-amber-500/[0.07]', icon: 'text-amber-600 dark:text-amber-300', title: 'text-amber-900 dark:text-amber-200' },
  rose: { wrap: 'border-rose-200/80 bg-rose-50/70 dark:border-rose-500/20 dark:bg-rose-500/[0.07]', icon: 'text-rose-600 dark:text-rose-300', title: 'text-rose-900 dark:text-rose-200' },
  emerald: { wrap: 'border-emerald-200/80 bg-emerald-50/70 dark:border-emerald-500/20 dark:bg-emerald-500/[0.07]', icon: 'text-emerald-600 dark:text-emerald-300', title: 'text-emerald-900 dark:text-emerald-200' },
  slate: { wrap: 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50', icon: 'text-slate-500 dark:text-slate-400', title: 'text-slate-800 dark:text-slate-200' },
}

export function Callout({ tone = 'indigo', title, children, icon, className = '' }) {
  const style = CALLOUT_TONES[tone] || CALLOUT_TONES.indigo
  const Icon = icon || (tone === 'amber' ? AlertTriangle : tone === 'rose' ? XCircle : tone === 'emerald' ? CheckCircle2 : Info)
  return (
    <div className={classNames('flex items-start gap-3 rounded-xl border px-4 py-3.5', style.wrap, className)}>
      <Icon className={classNames('mt-0.5 h-[18px] w-[18px] flex-shrink-0', style.icon)} />
      <div className="min-w-0 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {title ? <p className={classNames('mb-0.5 font-semibold', style.title)}>{title}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  )
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-slate-500 dark:text-slate-400">
      <Spinner size="lg" className="text-brand-600 dark:text-brand-400" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  )
}

export function TableSkeleton({ rows = 5, cols = 5 }) {
  return (
    <div className="space-y-3 p-5">
      {Array.from({ length: rows }).map((_, row) => (
        <div key={row} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, col) => (
            <div key={col} className="skeleton h-5" style={{ opacity: 1 - row * 0.12 }} />
          ))}
        </div>
      ))}
    </div>
  )
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-500 dark:bg-rose-500/10 dark:text-rose-300">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">We could not load this page</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{message || 'Please try again.'}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  )
}

export function ScoreBar({ value, color = 'bg-brand-500', label }) {
  const numeric = Number(value)
  const safe = Number.isFinite(numeric) ? Math.max(0, Math.min(100, numeric)) : 0
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-1.5 w-full min-w-[70px] overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={classNames('h-full rounded-full', color)} style={{ width: `${safe}%` }} />
      </div>
      {label ? <span className="w-12 flex-shrink-0 text-right text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">{label}</span> : null}
    </div>
  )
}
