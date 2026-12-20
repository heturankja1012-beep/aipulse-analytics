import { Activity } from 'lucide-react'

export default function Brand({ light = false, className = '' }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <div className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-teal-500 shadow-md shadow-brand-500/30">
        <Activity className="h-5 w-5 text-white" strokeWidth={2.6} />
      </div>
      <div className="leading-none">
        <span className={`font-display text-[19px] font-extrabold tracking-tight ${light ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
          AI<span className="text-brand-500 dark:text-brand-400">Pulse</span>
        </span>
        <span className={`mt-1 block text-[8.5px] font-bold uppercase tracking-[0.24em] ${light ? 'text-white/60' : 'text-slate-400 dark:text-slate-500'}`}>
          Analytics
        </span>
      </div>
    </div>
  )
}
