import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Columns3,
  Download,
  FileText,
  Gauge,
  Layers,
  RefreshCw,
  Sparkles,
  Table2,
  Trash2,
  Wand2,
} from 'lucide-react'
import { ChartCanvas, ChartCard, ChartEmpty, CorrelationHeatmap } from '../components/charts.jsx'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Modal, PageHeader, PageLoader, ProgressBar, ScoreBar, Tabs, Toggle } from '../components/ui.jsx'
import { useTheme } from '../context/ThemeContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, downloadFile, errorMessage } from '../lib/api.js'
import { baseOptions, PALETTE } from '../lib/charts.js'
import { classNames, formatFeatureValue, formatNumber, truncate } from '../lib/format.js'

function qualityTone(score) {
  if (score >= 85) return 'emerald'
  if (score >= 70) return 'teal'
  if (score >= 55) return 'amber'
  return 'rose'
}

const TONE_HEX = { emerald: '#10b981', teal: '#14b8a6', amber: '#f59e0b', rose: '#f43f5e' }

function ScoreRing({ score = 0, grade = '—' }) {
  const tone = qualityTone(score)
  const color = TONE_HEX[tone]
  const clamped = Math.max(0, Math.min(100, Number(score) || 0))
  return (
    <div className="relative grid h-32 w-32 flex-shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${color} ${clamped * 3.6}deg, rgba(148,163,184,0.16) 0deg)` }}>
      <div className="grid h-[104px] w-[104px] place-items-center rounded-full bg-white text-center dark:bg-slate-900">
        <div>
          <p className="font-display text-[28px] font-extrabold leading-none text-slate-900 dark:text-white">{formatNumber(score, 0)}</p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Grade {grade}</p>
        </div>
      </div>
    </div>
  )
}

function kindTone(kind) {
  return kind === 'numeric' ? 'indigo' : kind === 'datetime' ? 'amber' : 'teal'
}

export default function DatasetDetail() {
  const { datasetId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { isDark } = useTheme()
  const [ds, setDs] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('overview')
  const [cleanOpen, setCleanOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const [cleanForm, setCleanForm] = useState({ drop_duplicates: true, missing_strategy: 'auto', drop_high_missing: true, high_missing_threshold: 0.6 })
  const [distIndex, setDistIndex] = useState(0)
  const distRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.get(`/api/datasets/${datasetId}`)
      setDs(data)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [datasetId])

  useEffect(() => {
    load()
  }, [load])

  const profile = ds?.profile || {}
  const quality = profile.quality || { score: ds?.quality_score || 0, grade: '—', suggestions: [] }
  const columns = profile.columns || []
  const cleaning = ds?.cleaning || {}
  const distributions = profile.distributions || []

  const distChart = useMemo(() => {
    const dist = distributions[distIndex]
    if (!dist) return null
    const isCat = dist.kind === 'categorical'
    return {
      labels: dist.labels,
      datasets: [
        {
          label: 'Rows',
          data: dist.values,
          backgroundColor: dist.values.map((_, index) => `${isCat ? PALETTE.teal : PALETTE.indigo}${index % 2 === 0 ? 'e6' : 'b3'}`),
          borderRadius: 7,
          maxBarThickness: 46,
        },
      ],
    }
  }, [distributions, distIndex])

  const distOptions = useMemo(() => {
    const dist = distributions[distIndex]
    const options = baseOptions(isDark, { legend: false })
    options.scales.y.beginAtZero = true
    options.scales.y.ticks.precision = 0
    options.scales.x.ticks.maxRotation = dist?.kind === 'numeric' ? 35 : 25
    if (dist?.kind === 'categorical' && dist.labels.length > 5) {
      options.indexAxis = 'y'
      options.scales = {
        x: { beginAtZero: true, grid: { color: isDark ? 'rgba(148,163,184,0.13)' : 'rgba(100,116,139,0.12)', drawTicks: false }, border: { display: false }, ticks: { color: isDark ? '#94a3b8' : '#64748b', precision: 0, font: { size: 10.5 } } },
        y: { grid: { display: false }, border: { display: false }, ticks: { color: isDark ? '#cbd5e1' : '#475569', font: { size: 11 }, autoSkip: false } },
      }
    }
    return options
  }, [distributions, distIndex, isDark])

  const cleanSubmit = async () => {
    setBusy('clean')
    try {
      const updated = await api.post(`/api/datasets/${datasetId}/clean`, cleanForm)
      setDs(updated)
      setDistIndex(0)
      setCleanOpen(false)
      toast.success('Dataset cleaned', `${updated.cleaning?.rows_before ?? ''} → ${updated.cleaning?.rows_after ?? ''} rows · quality ${updated.quality_score}/100`)
    } catch (err) {
      toast.error('Cleaning failed', errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const resetCleaning = async () => {
    setBusy('reset')
    try {
      const updated = await api.post(`/api/datasets/${datasetId}/reset-cleaning`, {})
      setDs(updated)
      setDistIndex(0)
      toast.info('Cleaning reset', 'The original data is active again.')
    } catch (err) {
      toast.error('Reset failed', errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const download = async () => {
    try {
      setBusy('download')
      await downloadFile(`/api/datasets/${datasetId}/download`, `${ds.name}${ds.is_cleaned ? '_cleaned.csv' : `.${ds.file_type}`}`)
    } catch (err) {
      toast.error('Download failed', errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const confirmDelete = async () => {
    setBusy('delete')
    try {
      await api.delete(`/api/datasets/${datasetId}`)
      toast.success('Dataset deleted', ds.name)
      navigate('/datasets')
    } catch (err) {
      toast.error('Could not delete dataset', errorMessage(err))
      setDeleteOpen(false)
    } finally {
      setBusy('')
    }
  }

  if (loading) return <PageLoader label="Loading dataset profile…" />
  if (error || !ds) {
    return (
      <div>
        <PageHeader backTo="/datasets" title="Dataset" />
        <ErrorState message={error || 'Dataset not found.'} onRetry={load} />
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        backTo="/datasets"
        backLabel="All datasets"
        eyebrow="Dataset profile"
        title={ds.name}
        description={ds.description || `Uploaded as ${ds.original_filename}`}
        actions={
          <>
            <Button variant="secondary" icon={Download} loading={busy === 'download'} onClick={download}>Download</Button>
            <Button variant="secondary" icon={Wand2} onClick={() => setCleanOpen(true)}>{ds.is_cleaned ? 'Clean again' : 'Clean data'}</Button>
            <Link to={`/train?dataset=${ds.id}`} className="btn-primary"><Sparkles className="h-4 w-4" /> Train a model</Link>
            <button type="button" onClick={() => setDeleteOpen(true)} className="btn-ghost px-2.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-300" title="Delete dataset" aria-label="Delete dataset"><Trash2 className="h-4 w-4" /></button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Badge tone="indigo">{ds.file_type.toUpperCase()} file</Badge>
        <Badge tone={qualityTone(ds.quality_score)} icon={Gauge}>Quality {formatNumber(ds.quality_score, 0)} / 100 · Grade {quality.grade}</Badge>
        {ds.is_cleaned ? <Badge tone="teal" icon={Wand2}>Cleaned version active</Badge> : <Badge tone="slate">Raw data</Badge>}
        <span className="text-xs text-slate-400">Original file: {ds.original_filename}</span>
      </div>

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Rows', value: formatNumber(ds.row_count, 0), hint: `${formatNumber(profile.rows || ds.row_count, 0)} in source file`, icon: Table2, tone: 'indigo' },
          { label: 'Columns', value: formatNumber(ds.column_count, 0), hint: `${profile.numeric_columns ?? 0} numeric · ${profile.categorical_columns ?? 0} categorical`, icon: Columns3, tone: 'teal' },
          { label: 'Missing cells', value: formatNumber(profile.missing_cells ?? 0, 0), hint: `${formatNumber(profile.missing_pct ?? 0, 1)}% of all cells`, icon: AlertTriangle, tone: (profile.missing_cells ?? 0) > 0 ? 'amber' : 'emerald' },
          { label: 'Duplicate rows', value: formatNumber(profile.duplicate_rows ?? 0, 0), hint: `${formatNumber(profile.duplicate_pct ?? 0, 1)}% of rows`, icon: Layers, tone: (profile.duplicate_rows ?? 0) > 0 ? 'amber' : 'emerald' },
        ].map((item) => (
          <div key={item.label} className="card p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-2 font-display text-[26px] font-extrabold leading-none text-slate-900 dark:text-white">{item.value}</p>
              </div>
              <div className={classNames('grid h-9 w-9 place-items-center rounded-xl', item.tone === 'amber' ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300' : item.tone === 'emerald' ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300' : item.tone === 'teal' ? 'bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-300' : 'bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300')}><item.icon className="h-4 w-4" /></div>
            </div>
            <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">{item.hint}</p>
          </div>
        ))}
      </div>

      <Tabs
        className="mb-5"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview', icon: Gauge },
          { id: 'columns', label: 'Columns', icon: Columns3, count: columns.length },
          { id: 'preview', label: 'Data preview', icon: Table2 },
          { id: 'charts', label: 'Charts & correlation', icon: BarChart3 },
        ]}
      />

      {tab === 'overview' ? (
        <div className="grid gap-5 xl:grid-cols-3">
          <div className="space-y-5 xl:col-span-2">
            <Card className="p-5 sm:p-6">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                <ScoreRing score={quality.score} grade={quality.grade} />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Dataset quality score</h2>
                  <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                    The score starts at 100 and subtracts points for missing values, duplicate rows, near-empty columns, constant columns and very small samples. It measures readiness, not model accuracy.
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ['Completeness', 100 - (profile.missing_pct || 0)],
                      ['Uniqueness', 100 - (profile.duplicate_pct || 0)],
                      ['Numeric features', columns.filter((c) => c.kind === 'numeric').length ? 'Yes' : 'Low'],
                      ['Memory', `${formatNumber(profile.memory_kb || 0, 1)} KB`],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
                        <p className="mt-1 text-sm font-bold text-slate-800 dark:text-slate-100">{typeof value === 'number' ? `${formatNumber(value, 1)}%` : value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">What to check</p>
                <ul className="mt-2.5 space-y-2">
                  {(quality.suggestions || []).map((suggestion, index) => (
                    <li key={index} className="flex items-start gap-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      {cleaning.actions && ds.is_cleaned && index === 0 ? <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-500" /> : <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-500" />}
                      <span>{suggestion}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Data cleaning</h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Create a cleaned copy without changing the original upload.</p>
                </div>
                <div className="flex items-center gap-2">
                  {ds.is_cleaned ? <Button variant="ghost" size="sm" icon={RefreshCw} loading={busy === 'reset'} onClick={resetCleaning}>Reset</Button> : null}
                  <Button size="sm" icon={Wand2} onClick={() => setCleanOpen(true)}>{ds.is_cleaned ? 'Clean again' : 'Configure cleaning'}</Button>
                </div>
              </div>
              {ds.is_cleaned && cleaning.actions?.length ? (
                <div className="mt-4">
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Badge tone="teal">{formatNumber(cleaning.rows_before, 0)} → {formatNumber(cleaning.rows_after, 0)} rows</Badge>
                    <Badge tone="indigo">{cleaning.duplicates_removed || 0} duplicates removed</Badge>
                    <Badge tone="violet">{cleaning.missing_cells_before || 0} → {cleaning.missing_cells_after || 0} missing cells</Badge>
                  </div>
                  <ul className="space-y-1.5">
                    {cleaning.actions.map((action, index) => (
                      <li key={index} className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300"><CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-teal-500" />{action}</li>
                    ))}
                  </ul>
                  {Object.keys(cleaning.imputed_columns || {}).length ? (
                    <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/70"><tr><th className="px-3 py-2 font-semibold text-slate-500">Imputed column</th><th className="px-3 py-2 font-semibold text-slate-500">Strategy</th><th className="px-3 py-2 font-semibold text-slate-500">Value used</th><th className="px-3 py-2 text-right font-semibold text-slate-500">Cells filled</th></tr></thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {Object.entries(cleaning.imputed_columns).map(([col, info]) => (
                            <tr key={col}><td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-300">{col}</td><td className="px-3 py-2 capitalize text-slate-500">{info.strategy}</td><td className="px-3 py-2 text-slate-700 dark:text-slate-300">{formatFeatureValue(info.value)}</td><td className="px-3 py-2 text-right text-slate-500">{info.count}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  <p className="mt-3 text-xs text-slate-400">Training will use this cleaned version. You can reset to the original file at any time.</p>
                </div>
              ) : (
                <Callout tone="indigo" className="mt-4" title="No cleaning applied yet">
                  Training already applies automatic cleaning inside the pipeline (drop duplicates, fill missing values, drop near-empty columns). Use <strong>Clean data</strong> to control it and inspect the result first.
                </Callout>
              )}
            </Card>
          </div>

          <div className="space-y-5">
            <Card className="p-5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Column types</h2>
              <div className="mt-4 space-y-3">
                {[
                  { label: 'Numeric', count: profile.numeric_columns || 0, tone: 'bg-brand-500', text: 'Used as numbers after scaling.' },
                  { label: 'Categorical', count: profile.categorical_columns || 0, tone: 'bg-teal-500', text: 'One-hot encoded; unseen values are ignored.' },
                  { label: 'Date / time', count: profile.datetime_columns || 0, tone: 'bg-amber-500', text: 'Can be selected as a time axis for charts.' },
                ].map((item) => (
                  <div key={item.label} className="flex items-start gap-3">
                    <span className={`mt-1.5 h-2.5 w-2.5 flex-shrink-0 rounded-full ${item.tone}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between"><p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{item.label}</p><span className="text-sm font-bold text-slate-900 dark:text-white">{item.count}</span></div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="relative overflow-hidden bg-gradient-to-br from-brand-600 to-slate-900 p-5 text-white">
              <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
              <Sparkles className="h-5 w-5 text-teal-300" />
              <h2 className="mt-3 font-display text-lg font-bold">Ready to train?</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-white/75">Choose a target column and let AIPulse compare several models with cross-validation.</p>
              <Link to={`/train?dataset=${ds.id}`} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-brand-700 transition hover:bg-brand-50">Train on this dataset <Sparkles className="h-4 w-4" /></Link>
            </Card>

            <Card className="p-5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">File details</h2>
              <dl className="mt-3 space-y-2.5 text-sm">
                {[['Original file', ds.original_filename], ['File type', ds.file_type.toUpperCase()], ['Memory', `${formatNumber(profile.memory_kb || 0, 1)} KB`], ['Rows in source', formatNumber(profile.rows || ds.row_count, 0)], ['Columns', ds.column_count]].map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">{label}</dt><dd className="max-w-[60%] truncate text-right font-medium text-slate-800 dark:text-slate-200" title={String(value)}>{value}</dd></div>
                ))}
              </dl>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'columns' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800">
                  <th className="th">Column</th><th className="th">Type</th><th className="th">Missing</th><th className="th">Unique</th><th className="th">Range / top values</th><th className="th">Example</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {columns.map((col) => (
                  <tr key={col.name} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="td font-mono text-[13px] font-semibold text-slate-900 dark:text-white">{col.name}</td>
                    <td className="td"><Badge tone={kindTone(col.kind)}>{col.kind}</Badge></td>
                    <td className="td">
                      <span className={col.missing_pct >= 40 ? 'font-semibold text-rose-600 dark:text-rose-400' : col.missing_pct > 0 ? 'font-semibold text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>{col.missing_pct}%</span>
                      <span className="ml-1 text-xs text-slate-400">({col.missing})</span>
                    </td>
                    <td className="td tabular-nums">{formatNumber(col.unique, 0)}</td>
                    <td className="td max-w-[320px]">
                      {col.kind === 'numeric' ? (
                        <div className="w-48">
                          <p className="mb-1.5 text-xs text-slate-600 dark:text-slate-300">{formatFeatureValue(col.min)} → {formatFeatureValue(col.max)} <span className="text-slate-400">· mean {formatFeatureValue(col.mean)}</span></p>
                          <ScoreBar value={col.max !== col.min ? ((col.mean - col.min) / (col.max - col.min)) * 100 : 50} color="bg-brand-400" />
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {(col.top_values || []).slice(0, 4).map((item) => <Badge key={item.value} tone="slate">{truncate(item.value, 16)} · {item.count}</Badge>)}
                          {!(col.top_values || []).length ? <span className="text-xs text-slate-400">No values</span> : null}
                        </div>
                      )}
                    </td>
                    <td className="td max-w-[140px] truncate font-mono text-xs">{formatFeatureValue(col.example)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {tab === 'preview' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <div><p className="text-sm font-semibold text-slate-800 dark:text-slate-100">First {Math.min(15, ds.preview?.length || 0)} rows</p><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Empty cells are shown as —. Scroll sideways to see every column.</p></div>
            <Badge tone="indigo">{formatNumber(ds.row_count, 0)} rows total</Badge>
          </div>
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full min-w-max text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 shadow-sm dark:bg-slate-800">
                <tr>{columns.map((col) => <th key={col.name} className="whitespace-nowrap border-b border-slate-200 px-3.5 py-3 font-mono font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">{col.name}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(ds.preview || []).map((row, index) => (
                  <tr key={index} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    {columns.map((col) => {
                      const value = row[col.name]
                      return <td key={col.name} className="max-w-[240px] truncate whitespace-nowrap px-3.5 py-2.5 text-slate-600 dark:text-slate-300" title={value === null || value === undefined ? '' : String(value)}>{value === null || value === undefined ? <span className="text-slate-300 dark:text-slate-600">—</span> : String(value)}</td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {tab === 'charts' ? (
        <div className="space-y-5">
          <ChartCard
            title="Column distribution"
            subtitle={distributions.length ? 'How values are spread in the selected column.' : 'No distributions are available.'}
            chartRef={distRef}
            filename={`distribution-${distributions[distIndex]?.name || 'column'}.png`}
            actions={
              distributions.length ? (
                <select className="input w-auto max-w-[200px] py-1.5 text-xs" value={distIndex} onChange={(event) => setDistIndex(Number(event.target.value))} aria-label="Choose a column to chart">
                  {distributions.map((dist, index) => <option key={dist.name} value={index}>{dist.name} ({dist.kind})</option>)}
                </select>
              ) : null
            }
          >
            {!distChart ? <ChartEmpty message="No numeric or categorical distributions are available." /> : <ChartCanvas type="bar" data={distChart} options={distOptions} chartRef={distRef} height={distributions[distIndex]?.kind === 'categorical' && distributions[distIndex]?.labels.length > 5 ? 'h-80' : 'h-72'} />}
          </ChartCard>
          <Card className="p-5">
            <div className="mb-4">
              <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Correlation heatmap</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Linear relationships between numeric columns. Strong correlation with the target often helps prediction; strong correlation between two inputs can cause redundancy.</p>
            </div>
            <CorrelationHeatmap columns={profile.correlation?.columns || []} matrix={profile.correlation?.matrix || []} />
          </Card>
        </div>
      ) : null}

      {/* Cleaning modal */}
      <Modal
        open={cleanOpen}
        onClose={() => !busy && setCleanOpen(false)}
        title="Clean and prepare data"
        subtitle="Cleaning always starts from the original uploaded file, so you can change options safely."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCleanOpen(false)} disabled={busy === 'clean'}>Cancel</Button>
            <Button loading={busy === 'clean'} icon={Wand2} onClick={cleanSubmit}>{busy === 'clean' ? 'Cleaning data…' : 'Apply cleaning'}</Button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <Toggle checked={cleanForm.drop_duplicates} onChange={(value) => setCleanForm({ ...cleanForm, drop_duplicates: value })} label="Remove duplicate rows" description="Keeps the first copy of each identical row." />
          </div>
          <div>
            <label htmlFor="missing-strategy" className="label">Missing values</label>
            <select id="missing-strategy" className="input" value={cleanForm.missing_strategy} onChange={(event) => setCleanForm({ ...cleanForm, missing_strategy: event.target.value })}>
              <option value="auto">Fill automatically (median for numbers, most frequent for text)</option>
              <option value="median_mode">Fill with median / most frequent value</option>
              <option value="drop_rows">Remove rows that contain any missing value</option>
            </select>
            <p className="hint">Automatic filling is usually safer than dropping rows because you keep more data. Missing values are calculated from the data you upload.</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <Toggle checked={cleanForm.drop_high_missing} onChange={(value) => setCleanForm({ ...cleanForm, drop_high_missing: value })} label="Drop columns with too many missing values" description="Columns at or above the threshold are removed before imputation." />
            {cleanForm.drop_high_missing ? (
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300"><span>Drop threshold</span><span>{Math.round(cleanForm.high_missing_threshold * 100)}% missing</span></div>
                <input type="range" min="0.2" max="0.95" step="0.05" value={cleanForm.high_missing_threshold} onChange={(event) => setCleanForm({ ...cleanForm, high_missing_threshold: Number(event.target.value) })} className="w-full accent-brand-600" />
                <p className="hint">Lower values drop more columns. A common choice is 60%.</p>
              </div>
            ) : null}
          </div>
          <Callout tone="teal" icon={CheckCircle2}>After cleaning, AIPulse recalculates the quality score, column profile and charts and saves a separate cleaned CSV.</Callout>
        </div>
      </Modal>

      {/* Delete modal */}
      <Modal
        open={deleteOpen}
        onClose={() => busy !== 'delete' && setDeleteOpen(false)}
        title="Delete this dataset?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)} disabled={busy === 'delete'}>Keep dataset</Button>
            <Button variant="danger" icon={Trash2} loading={busy === 'delete'} onClick={confirmDelete}>Delete permanently</Button>
          </>
        }
      >
        <Callout tone="amber" title="This cannot be undone">
          <strong>{ds.name}</strong> and its files will be removed. If a training run uses this dataset, delete that run first.
        </Callout>
      </Modal>
    </div>
  )
}
