import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, BrainCircuit, Search, Sparkles, Trash2 } from 'lucide-react'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Modal, PageHeader, ScoreBar, TableSkeleton } from '../components/ui.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, errorMessage } from '../lib/api.js'
import { formatDate, formatNumber, formatPercent } from '../lib/format.js'

function primaryDisplay(run) {
  const score = run.metrics_summary?.best_test_score
  return run.task_type === 'regression' ? formatNumber(score, 4) : formatPercent(score, 1)
}

export default function Models() {
  const toast = useToast()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [taskFilter, setTaskFilter] = useState('all')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.get('/api/trainings')
      setItems(data.items || [])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return items.filter((run) => {
      if (taskFilter !== 'all' && run.task_type !== taskFilter) return false
      if (!needle) return true
      return `${run.name} ${run.dataset_name} ${run.best_model_name} ${run.target_column}`.toLowerCase().includes(needle)
    })
  }, [items, query, taskFilter])

  const stats = useMemo(() => ({
    total: items.length,
    regression: items.filter((r) => r.task_type === 'regression').length,
    classification: items.filter((r) => r.task_type === 'classification').length,
    algorithms: items.reduce((sum, r) => sum + (r.model_count || 0), 0),
  }), [items])

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.delete(`/api/trainings/${deleteTarget.id}`)
      toast.success('Training run deleted', `${deleteTarget.name} and its predictions were removed.`)
      setDeleteTarget(null)
      load()
    } catch (err) {
      toast.error('Could not delete training run', errorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Model registry"
        title="Trained models"
        description="Every training run keeps its models, metrics, charts and reports so you can compare results and reuse the best model."
        actions={<Link to="/train" className="btn-primary"><Sparkles className="h-4 w-4" /> Train a new model</Link>}
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['Training runs', stats.total, 'indigo'],
          ['Algorithms trained', stats.algorithms, 'violet'],
          ['Regression runs', stats.regression, 'sky'],
          ['Classification runs', stats.classification, 'teal'],
        ].map(([label, value, tone]) => (
          <div key={label} className="card flex items-center justify-between p-5">
            <div><p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p><p className="mt-2 font-display text-[26px] font-extrabold leading-none text-slate-900 dark:text-white">{loading ? '—' : value}</p></div>
            <div className={`grid h-10 w-10 place-items-center rounded-xl ${tone === 'indigo' ? 'bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300' : tone === 'violet' ? 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300' : tone === 'teal' ? 'bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-300' : 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300'}`}><BrainCircuit className="h-[18px] w-[18px]" /></div>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input py-2 pl-9" placeholder="Search runs, datasets, models…" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search training runs" />
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {[['all', 'All'], ['regression', 'Regression'], ['classification', 'Classification']].map(([value, label]) => (
              <button key={value} type="button" onClick={() => setTaskFilter(value)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${taskFilter === value ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}>{label}</button>
            ))}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : error ? (
          <div className="p-5"><ErrorState message={error} onRetry={load} /></div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={BrainCircuit}
            title="No trained models yet"
            description="Train your first model and AIPulse will compare several algorithms, tune them with cross-validation and keep the best one ready for predictions."
            action={<Link to="/train" className="btn-primary"><Sparkles className="h-4 w-4" /> Train your first model</Link>}
          />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Search} title="No runs match these filters" description="Try a different search or clear the task filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800">
                  <th className="th">Training run</th><th className="th">Task</th><th className="th">Selected model</th><th className="th">Test score</th><th className="th">CV mean</th><th className="th">Models</th><th className="th">Trained</th><th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filtered.map((run) => {
                  const isClass = run.task_type === 'classification'
                  const score = run.metrics_summary?.best_test_score
                  return (
                    <tr key={run.id} className="group transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="td">
                        <Link to={`/models/${run.id}`} className="block">
                          <p className="font-semibold text-slate-900 transition group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-300">{run.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{run.dataset_name || 'Dataset deleted'} · target <span className="font-mono">{run.target_column}</span></p>
                        </Link>
                      </td>
                      <td className="td"><Badge tone={isClass ? 'teal' : 'indigo'}>{isClass ? 'Classification' : 'Regression'}</Badge></td>
                      <td className="td"><span className="font-semibold text-slate-800 dark:text-slate-100">{run.best_model_name}</span></td>
                      <td className="td"><div className="w-36"><ScoreBar value={Math.max(0, Math.min(100, (Number(score) || 0) * 100))} color={isClass ? 'bg-teal-500' : 'bg-violet-500'} label={primaryDisplay(run)} /></div></td>
                      <td className="td tabular-nums">{formatNumber(run.metrics_summary?.best_cv_mean, 3)}<span className="text-xs text-slate-400"> ± {formatNumber(run.metrics_summary?.best_cv_std, 3)}</span></td>
                      <td className="td"><Badge tone="slate">{run.model_count || 0} compared</Badge></td>
                      <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(run.created_at)}</td>
                      <td className="td">
                        <div className="flex items-center justify-end gap-1">
                          <Link to={`/models/${run.id}`} className="rounded-lg p-2 text-slate-400 transition hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-500/10 dark:hover:text-brand-300" title="Open evaluation" aria-label={`Open ${run.name}`}><ArrowUpRight className="h-4 w-4" /></Link>
                          <button type="button" onClick={() => setDeleteTarget(run)} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300" title="Delete training run" aria-label={`Delete ${run.name}`}><Trash2 className="h-4 w-4" /></button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete this training run?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Keep run</Button>
            <Button variant="danger" icon={Trash2} loading={deleting} onClick={confirmDelete}>Delete run</Button>
          </>
        }
      >
        <Callout tone="amber" title="Predictions will also be removed">
          <strong>{deleteTarget?.name}</strong>, its saved model files and every prediction made with it will be deleted. Generated reports that are already saved stay in your Reports list. This cannot be undone.
        </Callout>
      </Modal>
    </div>
  )
}
