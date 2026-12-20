import { Bar, Doughnut, Line, Scatter } from 'react-chartjs-2'
import { Download, BarChart3 } from 'lucide-react'
import { useTheme } from '../context/ThemeContext.jsx'
import { classNames } from '../lib/format.js'
import '../lib/charts.js'

const COMPONENTS = { bar: Bar, line: Line, scatter: Scatter, doughnut: Doughnut }

export function ChartCanvas({ type = 'bar', data, options, height = 'h-64', chartRef, className = '' }) {
  const Comp = COMPONENTS[type] || Bar
  return (
    <div className={classNames('relative w-full', height, className)}>
      <Comp ref={chartRef} data={data} options={options} />
    </div>
  )
}

function exportChart(chartRef, filename) {
  const instance = chartRef?.current
  if (!instance || typeof instance.toBase64Image !== 'function') return
  const link = document.createElement('a')
  link.href = instance.toBase64Image('image/png', 1)
  link.download = filename || 'chart.png'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function ChartCard({ title, subtitle, children, chartRef, filename = 'chart.png', actions, className = '', bodyClassName = '' }) {
  return (
    <div className={classNames('card flex min-w-0 flex-col p-5', className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">{title}</h3>
          {subtitle ? <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{subtitle}</p> : null}
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          {actions}
          {chartRef ? (
            <button
              type="button"
              onClick={() => exportChart(chartRef, filename)}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              title="Download chart as PNG"
              aria-label="Download chart as PNG"
            >
              <Download className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>
      <div className={classNames('min-w-0 flex-1', bodyClassName)}>{children}</div>
    </div>
  )
}

export function ChartEmpty({ message = 'No chart data is available for this view.' }) {
  return (
    <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center dark:border-slate-800">
      <BarChart3 className="mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
      <p className="max-w-xs text-xs leading-relaxed text-slate-400 dark:text-slate-500">{message}</p>
    </div>
  )
}

export function CorrelationHeatmap({ columns = [], matrix = [] }) {
  const { isDark } = useTheme()
  if (!columns.length || !matrix.length) return <ChartEmpty message="At least two numeric columns are needed for a correlation heatmap." />
  const cellColor = (value) => {
    const v = Math.max(-1, Math.min(1, Number(value) || 0))
    const alpha = Math.min(0.92, Math.abs(v) * 0.85 + (Math.abs(v) > 0.05 ? 0.08 : 0.02))
    return v >= 0 ? `rgba(79, 70, 229, ${alpha})` : `rgba(225, 29, 72, ${alpha})`
  }
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[520px]">
        <div className="grid gap-1" style={{ gridTemplateColumns: `minmax(108px, 1.3fr) repeat(${columns.length}, minmax(38px, 1fr))` }}>
          <div />
          {columns.map((col) => (
            <div key={col} className="truncate px-1 pb-1 text-center text-[10px] font-semibold text-slate-500 dark:text-slate-400" title={col}>
              {col.length > 9 ? `${col.slice(0, 8)}…` : col}
            </div>
          ))}
          {matrix.map((row, i) => (
            <div key={`row-${columns[i]}`} className="contents">
              <div className="flex items-center truncate pr-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300" title={columns[i]}>
                {columns[i].length > 16 ? `${columns[i].slice(0, 15)}…` : columns[i]}
              </div>
              {row.map((value, j) => {
                const v = Number(value) || 0
                return (
                  <div
                    key={`${i}-${j}`}
                    className="grid aspect-square min-h-[36px] place-items-center rounded-md text-[10px] font-semibold transition hover:scale-[1.06] hover:ring-2 hover:ring-brand-400/60"
                    style={{ backgroundColor: cellColor(v), color: Math.abs(v) > 0.5 ? '#ffffff' : isDark ? '#e2e8f0' : '#1e293b' }}
                    title={`${columns[i]} ↔ ${columns[j]}: ${v.toFixed(3)}`}
                  >
                    {v.toFixed(2)}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Correlation coefficient (Pearson). Values near 1 or −1 show a strong linear link.</span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded-sm bg-rose-500/80" /> −1
            <span className="mx-1 h-2.5 w-5 rounded-sm bg-slate-200 dark:bg-slate-700" /> 0
            <span className="h-2.5 w-5 rounded-sm bg-brand-600/80" /> +1
          </span>
        </div>
      </div>
    </div>
  )
}

export function ConfusionMatrixView({ labels = [], matrix = [] }) {
  if (!labels.length || !matrix.length) return <ChartEmpty message="A confusion matrix is not available for this run." />
  const max = Math.max(1, ...matrix.flat().map((v) => Number(v) || 0))
  return (
    <div className="overflow-x-auto">
      <div className="mx-auto min-w-[320px] max-w-2xl">
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `minmax(92px, 1.2fr) repeat(${labels.length}, minmax(50px, 1fr))` }}>
          <div className="flex items-end justify-end pr-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Actual ↓ / Pred →</div>
          {labels.map((label) => (
            <div key={`col-${label}`} className="truncate px-1 pb-1 text-center text-[11px] font-semibold text-slate-600 dark:text-slate-300" title={String(label)}>
              {String(label).length > 10 ? `${String(label).slice(0, 9)}…` : label}
            </div>
          ))}
          {matrix.map((row, i) => (
            <div key={`row-${i}`} className="contents">
              <div className="flex items-center truncate pr-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300" title={String(labels[i])}>
                {String(labels[i]).length > 14 ? `${String(labels[i]).slice(0, 13)}…` : labels[i]}
              </div>
              {row.map((value, j) => {
                const v = Number(value) || 0
                const intensity = v / max
                const isDiagonal = i === j
                return (
                  <div
                    key={`${i}-${j}`}
                    className={classNames('flex aspect-[1.5/1] min-h-[46px] flex-col items-center justify-center rounded-lg transition hover:scale-[1.03]', isDiagonal && 'ring-2 ring-teal-400/60')}
                    style={{
                      backgroundColor: v === 0 ? 'rgba(148,163,184,0.10)' : `rgba(79, 70, 229, ${0.12 + intensity * 0.8})`,
                      color: intensity > 0.5 ? '#ffffff' : undefined,
                    }}
                  >
                    <span className={classNames('text-sm font-bold', intensity <= 0.5 && 'text-slate-800 dark:text-slate-100')}>{v}</span>
                    <span className={classNames('text-[9px] font-medium', intensity > 0.5 ? 'text-white/75' : 'text-slate-400 dark:text-slate-500')}>{Math.round((v / max) * 100)}% of max</span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-[11px] text-slate-500 dark:text-slate-400">Correct predictions are on the diagonal (outlined in teal). Rows are real classes; columns are predicted classes.</p>
      </div>
    </div>
  )
}
