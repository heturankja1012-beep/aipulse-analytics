import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History as HistoryIcon,
  Search,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Modal, PageHeader, PageLoader, Spinner, TableSkeleton } from '../components/ui.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, buildQuery, downloadFile, errorMessage } from '../lib/api.js'
import { formatDate, formatNumber, formatPercent, predictionDisplay } from '../lib/format.js'

const EMPTY_FILTERS = { q: '', mode: '', task_type: '', model_id: '', date_from: '', date_to: '' }

function fmtValue(value) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return String(value)
  const abs = Math.abs(number)
  if (abs >= 1000) return number.toLocaleString(undefined, { maximumFractionDigits: 2 })
  if (abs >= 1) return number.toLocaleString(undefined, { maximumFractionDigits: 3 })
  return number.toLocaleString(undefined, { maximumFractionDigits: 5 })
}

function ResultBlock({ detail }) {
  const pred = detail.prediction
  if (detail.mode === 'batch' || Array.isArray(pred)) {
    const rows = pred || []
    const summary = detail.summary || {}
    const isClass = detail.task_type === 'classification'
    const featureNames = rows[0]?.inputs ? Object.keys(rows[0].inputs) : []
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Rows predicted</p><p className="mt-1 font-display text-xl font-extrabold text-slate-900 dark:text-white">{formatNumber(summary.count ?? rows.length, 0)}</p></div>
          {isClass ? (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Class counts</p><p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{Object.entries(summary.class_counts || {}).map(([k, v]) => `${k}: ${v}`).join(' · ') || '—'}</p></div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Average confidence</p><p className="mt-1 font-display text-xl font-extrabold text-slate-900 dark:text-white">{summary.average_confidence !== undefined && summary.average_confidence !== null ? formatPercent(summary.average_confidence, 1) : '—'}</p></div>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Average prediction</p><p className="mt-1 font-display text-xl font-extrabold text-slate-900 dark:text-white">{fmtValue(summary.average_prediction)}</p></div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Range</p><p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{fmtValue(summary.minimum_prediction)} to {fmtValue(summary.maximum_prediction)}</p></div>
            </>
          )}
        </div>
        {summary.warnings?.length ? <Callout tone="amber" icon={Target} title="Warnings"><ul className="space-y-1">{summary.warnings.map((w, i) => <li key={i}>• {w}</li>)}</ul></Callout> : null}
        <div>
          <p className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Prediction rows <span className="font-normal text-slate-400">(first {Math.min(30, rows.length)} of {rows.length})</span></p>
          <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-max text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800"><tr><th className="px-3 py-2.5 font-semibold text-slate-500">#</th>{featureNames.slice(0, 5).map((name) => <th key={name} className="px-3 py-2.5 font-mono font-semibold text-slate-500">{name}</th>)}{featureNames.length > 5 ? <th className="px-3 py-2.5 text-slate-400">…</th> : null}<th className="px-3 py-2.5 font-semibold text-slate-500">{isClass ? 'Class' : 'Predicted'}</th>{isClass ? <th className="px-3 py-2.5 font-semibold text-slate-500">Confidence</th> : <th className="px-3 py-2.5 font-semibold text-slate-500">Interval</th>}<th className="px-3 py-2.5 font-semibold text-slate-500">Actual</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {rows.slice(0, 30).map((row) => (
                  <tr key={row.row}>
                    <td className="px-3 py-2 text-slate-400">{row.row}</td>
                    {featureNames.slice(0, 5).map((name) => <td key={name} className="whitespace-nowrap px-3 py-2 text-slate-600 dark:text-slate-300">{typeof row.inputs?.[name] === 'number' ? fmtValue(row.inputs[name]) : String(row.inputs?.[name] ?? '—')}</td>)}
                    {featureNames.length > 5 ? <td className="px-3 py-2 text-slate-400">…</td> : null}
                    <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-900 dark:text-white">{isClass ? String(row.label) : fmtValue(row.value)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500 dark:text-slate-400">{isClass ? formatPercent(row.confidence, 1) : row.interval_lower !== null && row.interval_lower !== undefined ? `${fmtValue(row.interval_lower)} – ${fmtValue(row.interval_upper)}` : '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500 dark:text-slate-400">{row.actual === undefined || row.actual === null ? '—' : isClass ? String(row.actual) : fmtValue(row.actual)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    )
  }
  const isClass = detail.task_type === 'classification'
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-brand-200/60 bg-gradient-to-br from-brand-50/80 to-teal-50/50 p-5 dark:border-brand-500/20 dark:from-brand-500/10 dark:to-teal-500/[0.05]">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{isClass ? 'Predicted class' : `Predicted ${detail.target_column}`}</p>
        {isClass ? (
          <div className="mt-1.5 flex flex-wrap items-end justify-between gap-3">
            <p className="font-display text-3xl font-extrabold text-slate-900 dark:text-white">{pred?.label}</p>
            <Badge tone="teal">Confidence {formatPercent(pred?.confidence, 1)}</Badge>
          </div>
        ) : (
          <>
            <p className="mt-1.5 font-display text-[34px] font-extrabold leading-none text-slate-900 dark:text-white">{fmtValue(pred?.value)}</p>
            {pred?.interval_lower !== null && pred?.interval_lower !== undefined ? <p className="mt-2 text-sm font-medium text-slate-600 dark:text-slate-300">Approx. {pred.interval_pct || 95}% interval: {fmtValue(pred.interval_lower)} to {fmtValue(pred.interval_upper)}</p> : null}
          </>
        )}
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Input values</p>
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-sm">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {Object.entries(detail.inputs || {}).map(([key, value]) => (
                <tr key={key}><td className="w-1/2 bg-slate-50/70 px-4 py-2.5 font-mono text-xs font-semibold text-slate-600 dark:bg-slate-800/40 dark:text-slate-300">{key}</td><td className="px-4 py-2.5 text-slate-800 dark:text-slate-100">{typeof value === 'number' ? fmtValue(value) : String(value ?? '—')}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export default function History() {
  const toast = useToast()
  const [models, setModels] = useState([])
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [applied, setApplied] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ items: [], total: 0, pages: 1 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detailId, setDetailId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actualInput, setActualInput] = useState('')
  const [actualBusy, setActualBusy] = useState(false)
  const [reportBusy, setReportBusy] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    api.get('/api/predictions/available-models').then((res) => setModels(res.items || [])).catch(() => {})
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/api/predictions${buildQuery({ ...applied, page, limit: 8 })}`)
      setData(res)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [applied, page])

  useEffect(() => {
    load()
  }, [load])

  const loadDetail = useCallback(async (id) => {
    if (!id) return
    setDetailLoading(true)
    setDetail(null)
    try {
      const res = await api.get(`/api/predictions/${id}`)
      setDetail(res)
    } catch (err) {
      toast.error('Could not load prediction', errorMessage(err))
      setDetailId(null)
    } finally {
      setDetailLoading(false)
    }
  }, [toast])

  useEffect(() => {
    if (detailId) {
      setActualInput('')
      loadDetail(detailId)
    }
  }, [detailId, loadDetail])

  const applyFilters = (event) => {
    event.preventDefault()
    setApplied({ ...filters })
    setPage(1)
  }

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS)
    setApplied(EMPTY_FILTERS)
    setPage(1)
  }

  const makeReport = async (predictionId, format) => {
    setReportBusy(`${predictionId}-${format}`)
    try {
      const report = await api.post(`/api/reports/prediction/${predictionId}${buildQuery({ format })}`)
      await downloadFile(report.download_url, report.filename)
      toast.success('Report ready', `The ${format === 'pdf' ? 'PDF' : 'Excel'} report was generated and downloaded.`)
    } catch (err) {
      toast.error('Could not generate report', errorMessage(err))
    } finally {
      setReportBusy('')
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.delete(`/api/predictions/${deleteTarget.id}`)
      toast.success('Prediction deleted', 'The prediction record was removed from your history.')
      if (detailId === deleteTarget.id) setDetailId(null)
      setDeleteTarget(null)
      load()
    } catch (err) {
      toast.error('Could not delete prediction', errorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  const addActual = async () => {
    if (!detail) return
    if (actualInput.trim() === '') {
      toast.warning('Enter actual values first', detail.mode === 'batch' ? 'Type comma-separated values in row order.' : 'Type the real outcome.')
      return
    }
    const isClass = detail.task_type === 'classification'
    let actual
    if (detail.mode === 'batch') {
      const parts = actualInput.split(',').map((part) => part.trim())
      const expected = Array.isArray(detail.prediction) ? detail.prediction.length : 0
      if (parts.length !== expected) {
        toast.error('Wrong number of values', `Enter exactly ${expected} comma-separated values, one per predicted row.`)
        return
      }
      if (!isClass && parts.some((part) => part !== '' && !Number.isFinite(Number(part)))) {
        toast.error('Invalid numbers', 'Every actual value must be a number or left empty.')
        return
      }
      actual = parts.map((part) => (part === '' ? null : isClass ? part : Number(part)))
    } else {
      if (!isClass && !Number.isFinite(Number(actualInput))) {
        toast.error('Invalid number', 'The actual value must be a number for regression.')
        return
      }
      actual = isClass ? actualInput.trim() : Number(actualInput)
    }
    setActualBusy(true)
    try {
      const updated = await api.post(`/api/predictions/${detail.id}/actual`, { actual })
      setDetail(updated)
      setActualInput('')
      toast.success('Actual values saved', 'The prediction is now compared with the real outcome.')
      load()
    } catch (err) {
      toast.error('Could not save actual values', errorMessage(err))
    } finally {
      setActualBusy(false)
    }
  }

  const comparison = detail?.summary?.actual_comparison
  const activeFilterCount = Object.values(applied).filter(Boolean).length

  return (
    <div>
      <PageHeader
        eyebrow="Prediction history"
        title="Your prediction records"
        description="Search, filter and open every single or batch prediction. Compare predictions with real outcomes and download reports."
        actions={<Link to="/predict" className="btn-primary"><Zap className="h-4 w-4" /> New prediction</Link>}
      />

      <Card className="mb-5 p-4 sm:p-5">
        <form onSubmit={applyFilters} className="grid gap-3 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input py-2.5 pl-9" placeholder="Search inputs, results, models, IDs…" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} aria-label="Search prediction history" />
          </div>
          <select className="input py-2.5 lg:col-span-2" value={filters.mode} onChange={(event) => setFilters({ ...filters, mode: event.target.value })} aria-label="Filter by mode">
            <option value="">All modes</option><option value="single">Single</option><option value="batch">Batch</option>
          </select>
          <select className="input py-2.5 lg:col-span-2" value={filters.task_type} onChange={(event) => setFilters({ ...filters, task_type: event.target.value })} aria-label="Filter by task">
            <option value="">All tasks</option><option value="regression">Regression</option><option value="classification">Classification</option>
          </select>
          <select className="input py-2.5 lg:col-span-4" value={filters.model_id} onChange={(event) => setFilters({ ...filters, model_id: event.target.value })} aria-label="Filter by model">
            <option value="">All models</option>
            {models.map((m) => <option key={m.id} value={m.id}>{m.name} — {m.training_name}</option>)}
          </select>
          <div className="lg:col-span-3"><label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">From date</label><input type="date" className="input py-2" value={filters.date_from} onChange={(event) => setFilters({ ...filters, date_from: event.target.value })} /></div>
          <div className="lg:col-span-3"><label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">To date</label><input type="date" className="input py-2" value={filters.date_to} onChange={(event) => setFilters({ ...filters, date_to: event.target.value })} /></div>
          <div className="flex items-end gap-2 lg:col-span-6 lg:justify-end">
            <Button type="submit" icon={Search}>Apply filters</Button>
            <Button type="button" variant="secondary" onClick={resetFilters} disabled={!activeFilterCount && !Object.values(filters).some(Boolean)}>Clear</Button>
          </div>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{loading ? 'Loading…' : `${data.total} prediction${data.total === 1 ? '' : 's'} found`}{activeFilterCount ? <span className="ml-1 font-normal text-slate-400">with {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'}</span> : null}</p>
          <p className="text-xs text-slate-400">Page {data.page || 1} of {data.pages || 1}</p>
        </div>
        {loading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : error ? (
          <div className="p-5"><ErrorState message={error} onRetry={load} /></div>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title={activeFilterCount ? 'No predictions match these filters' : 'No predictions yet'}
            description={activeFilterCount ? 'Change or clear the filters to see more records.' : 'Make a single prediction or upload a batch file. Every result is saved here with its inputs, outputs and explanation.'}
            action={activeFilterCount ? <Button variant="secondary" onClick={resetFilters}>Clear filters</Button> : <Link to="/predict" className="btn-primary"><Zap className="h-4 w-4" /> Make your first prediction</Link>}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800">
                    <th className="th">Date &amp; time</th><th className="th">Mode</th><th className="th">Model / training</th><th className="th">Target</th><th className="th">Result</th><th className="th">Actual</th><th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {data.items.map((item) => (
                    <tr key={item.id} className="group transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(item.created_at, true)}<p className="mt-0.5 font-mono text-[10px] text-slate-400">#{item.id.slice(0, 8)}</p></td>
                      <td className="td"><Badge tone={item.mode === 'batch' ? 'violet' : 'sky'}>{item.mode === 'batch' ? 'Batch' : 'Single'}</Badge></td>
                      <td className="td"><p className="font-semibold text-slate-800 dark:text-slate-100">{item.model_name}</p><p className="mt-0.5 max-w-[220px] truncate text-xs text-slate-500 dark:text-slate-400">{item.training_name}</p></td>
                      <td className="td"><span className="font-mono text-xs">{item.target_column}</span><div className="mt-1"><Badge tone={item.task_type === 'classification' ? 'teal' : 'indigo'}>{item.task_type === 'classification' ? 'Classification' : 'Regression'}</Badge></div></td>
                      <td className="td font-semibold text-slate-900 dark:text-white">{predictionDisplay(item.prediction)}</td>
                      <td className="td">{item.has_actual ? <Badge tone="emerald" icon={CheckCircle2}>Compared</Badge> : <span className="text-xs text-slate-400">Not added</span>}</td>
                      <td className="td">
                        <div className="flex items-center justify-end gap-0.5">
                          <button type="button" onClick={() => setDetailId(item.id)} className="rounded-lg p-2 text-slate-400 transition hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-500/10 dark:hover:text-brand-300" title="View details" aria-label="View prediction"><Eye className="h-4 w-4" /></button>
                          <button type="button" onClick={() => makeReport(item.id, 'pdf')} disabled={Boolean(reportBusy)} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-500/10 dark:hover:text-rose-300" title="Download PDF report" aria-label="Download PDF report">{reportBusy === `${item.id}-pdf` ? <Spinner size="sm" /> : <FileText className="h-4 w-4" />}</button>
                          <button type="button" onClick={() => makeReport(item.id, 'excel')} disabled={Boolean(reportBusy)} className="rounded-lg p-2 text-slate-400 transition hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-40 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-300" title="Download Excel report" aria-label="Download Excel report">{reportBusy === `${item.id}-excel` ? <Spinner size="sm" /> : <FileSpreadsheet className="h-4 w-4" />}</button>
                          <button type="button" onClick={() => setDeleteTarget(item)} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300" title="Delete prediction" aria-label="Delete prediction"><Trash2 className="h-4 w-4" /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(data.pages || 1) > 1 ? (
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 dark:border-slate-800">
                <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
                <div className="flex items-center gap-1.5">
                  {Array.from({ length: data.pages }, (_, index) => index + 1).slice(Math.max(0, page - 3), page + 2).map((number) => (
                    <button key={number} type="button" onClick={() => setPage(number)} className={`h-8 w-8 rounded-lg text-xs font-semibold transition ${number === page ? 'bg-brand-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'}`}>{number}</button>
                  ))}
                </div>
                <Button variant="secondary" size="sm" disabled={page >= (data.pages || 1) || loading} onClick={() => setPage((p) => Math.min(data.pages || 1, p + 1))}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
              </div>
            ) : null}
          </>
        )}
      </Card>

      {/* Detail modal */}
      <Modal
        open={Boolean(detailId)}
        onClose={() => { if (!actualBusy && !reportBusy) { setDetailId(null); setDetail(null) } }}
        title={detail ? `${detail.mode === 'batch' ? 'Batch' : 'Single'} prediction details` : 'Prediction details'}
        subtitle={detail ? `${detail.model_name} · ${detail.training_name} · ${formatDate(detail.created_at, true)}` : ''}
        size="lg"
        footer={detail ? (
          <>
            <Button variant="ghost" icon={Trash2} onClick={() => setDeleteTarget(detail)} className="mr-auto text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10">Delete</Button>
            <Button variant="secondary" icon={FileText} loading={reportBusy === `${detail.id}-pdf`} disabled={Boolean(reportBusy)} onClick={() => makeReport(detail.id, 'pdf')}>PDF report</Button>
            <Button variant="secondary" icon={FileSpreadsheet} loading={reportBusy === `${detail.id}-excel`} disabled={Boolean(reportBusy)} onClick={() => makeReport(detail.id, 'excel')}>Excel report</Button>
            <Button variant="secondary" onClick={() => loadDetail(detail.id)} icon={Clock3}>Refresh</Button>
          </>
        ) : null}
      >
        {detailLoading || !detail ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Spinner /> Loading prediction…</div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={detail.mode === 'batch' ? 'violet' : 'sky'}>{detail.mode === 'batch' ? 'Batch prediction' : 'Single prediction'}</Badge>
              <Badge tone={detail.task_type === 'classification' ? 'teal' : 'indigo'}>{detail.task_type === 'classification' ? 'Classification' : 'Regression'}</Badge>
              {detail.model_id ? <Link to={`/models/${detail.training_id}`} className="text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Open training run →</Link> : null}
            </div>

            <ResultBlock detail={detail} />

            {/* Actual values */}
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              {comparison ? (
                <>
                  <p className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> Comparison with actual values</p>
                  {detail.task_type === 'regression' ? (
                    detail.mode === 'batch' ? (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {[['Rows compared', comparison.count], ['MAE', formatNumber(comparison.mae, 4)], ['RMSE', formatNumber(comparison.rmse, 4)], ['R²', formatNumber(comparison.r2, 4)]].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{value}</p></div>)}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {[['Actual', fmtValue(comparison.actual)], ['Predicted', fmtValue(comparison.predicted)], ['Error (pred − actual)', `${comparison.error > 0 ? '+' : ''}${fmtValue(comparison.error)}`], ['Inside 95% interval', comparison.within_interval === null || comparison.within_interval === undefined ? '—' : comparison.within_interval ? 'Yes' : 'No']].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{value}</p></div>)}
                      </div>
                    )
                  ) : detail.mode === 'batch' ? (
                    <div className="flex flex-wrap items-center gap-3"><Badge tone="emerald">{comparison.correct} correct</Badge><Badge tone={comparison.accuracy >= 0.8 ? 'emerald' : comparison.accuracy >= 0.6 ? 'amber' : 'rose'}>Accuracy {formatPercent(comparison.accuracy, 1)}</Badge><span className="text-xs text-slate-500 dark:text-slate-400">on {comparison.count} rows</span></div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3"><Badge tone={comparison.correct ? 'emerald' : 'rose'}>{comparison.correct ? 'Correct prediction' : 'Incorrect prediction'}</Badge><span className="text-sm text-slate-500 dark:text-slate-400">Actual: <strong className="text-slate-900 dark:text-white">{comparison.actual}</strong></span><span className="text-sm text-slate-500 dark:text-slate-400">Predicted: <strong className="text-slate-900 dark:text-white">{comparison.predicted}</strong></span></div>
                  )}
                </>
              ) : (
                <>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Add actual values to compare</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{detail.mode === 'batch' ? `Enter ${Array.isArray(detail.prediction) ? detail.prediction.length : 0} comma-separated values in the same order as the predicted rows. Use an empty entry if one row has no actual value.` : detail.task_type === 'classification' ? 'Select or type the real class.' : 'Type the real numeric value.'}</p>
                  <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                    {detail.mode === 'batch' ? (
                      <textarea className="input min-h-[70px] flex-1 font-mono text-xs" placeholder="1, 0, 0, 1, …" value={actualInput} onChange={(event) => setActualInput(event.target.value)} />
                    ) : detail.task_type === 'classification' && detail.prediction?.probabilities?.length ? (
                      <select className="input sm:max-w-[240px]" value={actualInput} onChange={(event) => setActualInput(event.target.value)}><option value="">Select actual class…</option>{detail.prediction.probabilities.map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}</select>
                    ) : detail.task_type === 'classification' ? (
                      <input className="input sm:max-w-[240px]" placeholder="Actual class" value={actualInput} onChange={(event) => setActualInput(event.target.value)} />
                    ) : (
                      <input type="number" step="any" className="input sm:max-w-[240px]" placeholder={`Actual ${detail.target_column}`} value={actualInput} onChange={(event) => setActualInput(event.target.value)} />
                    )}
                    <Button variant="secondary" icon={Target} loading={actualBusy} onClick={addActual}>Save actual</Button>
                  </div>
                </>
              )}
            </div>

            {detail.mode === 'single' && detail.explanations?.length ? (
              <div>
                <p className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Feature influence for this prediction</p>
                <div className="space-y-2">
                  {detail.explanations.slice(0, 6).map((item) => (
                    <div key={item.feature} className="rounded-xl border border-slate-200/80 px-3.5 py-3 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">{item.feature}</span><Badge tone={item.direction === 'increases' ? 'teal' : item.direction === 'decreases' ? 'rose' : 'slate'}>{item.impact_pct}% impact</Badge></div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{item.text}</p>
                    </div>
                  ))}
                </div>
                {detail.explanation_method ? <p className="mt-2 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">Method: {detail.explanation_method}. Feature influence is approximate because inputs can interact.</p> : null}
              </div>
            ) : null}
          </div>
        )}
      </Modal>

      {/* Delete confirm */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete this prediction record?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Keep record</Button>
            <Button variant="danger" icon={Trash2} loading={deleting} onClick={confirmDelete}>Delete prediction</Button>
          </>
        }
      >
        <Callout tone="amber" icon={Target} title="This cannot be undone">
          The saved inputs, results, explanations and actual-value comparison for this {deleteTarget?.mode} prediction will be removed. Reports you already downloaded are not affected.
        </Callout>
      </Modal>
    </div>
  )
}
