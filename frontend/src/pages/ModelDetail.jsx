import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BrainCircuit,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Gauge,
  Info,
  Layers,
  ListTree,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { ChartCanvas, ChartCard, ChartEmpty, ConfusionMatrixView, CorrelationHeatmap } from '../components/charts.jsx'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Modal, PageHeader, PageLoader, ScoreBar, Tabs } from '../components/ui.jsx'
import { useTheme } from '../context/ThemeContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, buildQuery, downloadFile, errorMessage } from '../lib/api.js'
import { axisTitle, baseOptions, chartColors, PALETTE } from '../lib/charts.js'
import { formatDate, formatNumber, formatPercent, truncate } from '../lib/format.js'

function fmtMetric(key, value, isClass) {
  if (value === null || value === undefined) return '—'
  if (isClass) {
    if (['accuracy', 'precision', 'recall', 'f1'].includes(key)) return formatPercent(value, 1)
    return formatNumber(value, 3)
  }
  return formatNumber(value, 4)
}

const CLASS_METRICS = [
  { key: 'accuracy', label: 'Accuracy', help: 'Share of all predictions that are correct.' },
  { key: 'precision', label: 'Precision', help: 'When the model predicts a class, how often it is right (weighted).' },
  { key: 'recall', label: 'Recall', help: 'How much of each real class the model finds (weighted).' },
  { key: 'f1', label: 'F1-score', help: 'Balance of precision and recall (weighted).' },
  { key: 'roc_auc', label: 'ROC-AUC', help: 'Ability to rank positive cases higher. 0.5 is random; 1.0 is perfect.' },
]
const REG_METRICS = [
  { key: 'r2', label: 'R² score', help: 'Share of the target variation explained. 1.0 is perfect; 0 is no better than the mean.' },
  { key: 'rmse', label: 'RMSE', help: 'Typical error in target units. Large errors count more.' },
  { key: 'mae', label: 'MAE', help: 'Average absolute error in target units.' },
  { key: 'mse', label: 'MSE', help: 'Mean squared error. Penalises large errors.' },
  { key: 'mape', label: 'MAPE (%)', help: 'Average percentage error. Useful when the target is positive.' },
]

const DRIFT_TONES = { stable: 'emerald', moderate: 'amber', significant: 'rose' }
const DRIFT_LABELS = { stable: 'Stable', moderate: 'Moderate drift', significant: 'Significant drift' }

export default function ModelDetail() {
  const { trainingId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { isDark } = useTheme()
  const [run, setRun] = useState(null)
  const [datasets, setDatasets] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('performance')
  const [reportBusy, setReportBusy] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [chartLimit, setChartLimit] = useState('100')
  const [driftDatasetId, setDriftDatasetId] = useState('')
  const [drift, setDrift] = useState(null)
  const [driftLoading, setDriftLoading] = useState(false)

  const scoreRef = useRef(null)
  const actualRef = useRef(null)
  const residualRef = useRef(null)
  const distributionRef = useRef(null)
  const timeRef = useRef(null)
  const importanceRef = useRef(null)
  const rocRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [runData, datasetData] = await Promise.all([
        api.get(`/api/trainings/${trainingId}`),
        api.get('/api/datasets').catch(() => ({ items: [] })),
      ])
      setRun(runData)
      setDatasets(datasetData.items || [])
      setDriftDatasetId((current) => current || runData.dataset_id || datasetData.items?.[0]?.id || '')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [trainingId])

  useEffect(() => {
    load()
  }, [load])

  const isClass = run?.task_type === 'classification'
  const colors = chartColors(isDark)
  const summary = run?.metrics_summary || {}
  const best = useMemo(() => run?.models?.find((m) => m.is_best) || run?.models?.[0], [run])
  const bestMetrics = best?.metrics || {}
  const bestTrain = best?.train_metrics || {}
  const preprocessing = run?.preprocessing || {}
  const charts = run?.charts || {}
  const sortedModels = useMemo(() => [...(run?.models || [])].sort((a, b) => (b.cv?.mean ?? -999) - (a.cv?.mean ?? -999)), [run])
  const importance = (run?.feature_importance || []).filter((item) => item.importance !== null && item.importance !== undefined)
  const featureList = run?.feature_columns || []

  const cvTable = useMemo(() => sortedModels.map((m) => ({ ...m })), [sortedModels])

  // ---------------- charts ----------------
  const comparisonData = useMemo(() => {
    if (!run) return null
    return {
      labels: sortedModels.map((m) => m.name),
      datasets: [
        { label: 'CV mean', data: sortedModels.map((m) => m.cv?.mean ?? 0), backgroundColor: PALETTE.indigo, borderRadius: 6, maxBarThickness: 28 },
        { label: 'Held-out test', data: sortedModels.map((m) => (isClass ? m.metrics?.accuracy : m.metrics?.r2) ?? 0), backgroundColor: PALETTE.teal, borderRadius: 6, maxBarThickness: 28 },
        { label: 'Train', data: sortedModels.map((m) => (isClass ? m.train_metrics?.accuracy : m.train_metrics?.r2) ?? 0), backgroundColor: PALETTE.amber, borderRadius: 6, maxBarThickness: 28 },
      ],
    }
  }, [run, sortedModels, isClass])

  const comparisonOptions = useMemo(() => {
    if (!run) return {}
    const options = baseOptions(isDark, { legend: true })
    options.scales.y.beginAtZero = true
    if (isClass) options.scales.y.suggestedMax = 1.05
    options.scales.y.ticks.callback = (value) => (isClass ? `${Math.round(value * 100)}%` : value)
    options.scales.x.ticks.maxRotation = 28
    options.scales.x.ticks.autoSkip = false
    options.scales.x.ticks.font = { size: 10 }
    options.plugins.tooltip.callbacks = {
      label: (ctx) => ` ${ctx.dataset.label}: ${isClass ? `${(ctx.parsed.y * 100).toFixed(2)}%` : Number(ctx.parsed.y).toFixed(4)}`,
    }
    return options
  }, [run, isDark, isClass])

  const importanceRows = useMemo(() => [...importance].slice(0, 10).reverse(), [importance])

  const importanceData = useMemo(() => {
    if (!importanceRows.length) return null
    return {
      labels: importanceRows.map((r) => (r.feature.length > 22 ? `${r.feature.slice(0, 21)}…` : r.feature)),
      datasets: [
        {
          label: 'Score drop',
          data: importanceRows.map((r) => r.importance),
          backgroundColor: importanceRows.map((r) => (r.importance >= 0 ? PALETTE.indigo : PALETTE.rose)),
          borderRadius: 6,
          maxBarThickness: 22,
        },
      ],
    }
  }, [importanceRows])

  const importanceOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: false })
    options.indexAxis = 'y'
    options.scales = {
      x: { ...options.scales.y, beginAtZero: true, title: axisTitle(isClass ? 'Drop in accuracy when shuffled' : 'Drop in R² when shuffled', isDark) },
      y: { ...options.scales.x, grid: { display: false }, ticks: { color: colors.text, font: { size: 10.5, family: 'Inter' }, autoSkip: false } },
    }
    options.plugins.tooltip.callbacks = { label: (ctx) => ` Score drop: ${Number(ctx.parsed.x).toFixed(4)}` }
    return options
  }, [isDark, isClass, colors.text])

  const scatterRows = charts.actual_vs_predicted || []
  const visibleScatter = useMemo(() => {
    const rows = scatterRows.filter((r) => r.actual !== null && r.predicted !== null)
    return chartLimit === 'all' ? rows : rows.slice(0, Number(chartLimit))
  }, [scatterRows, chartLimit])

  const scatterData = useMemo(() => {
    if (!visibleScatter.length) return null
    const xs = visibleScatter.map((r) => Number(r.actual))
    const ys = visibleScatter.map((r) => Number(r.predicted))
    const low = Math.min(...xs, ...ys)
    const high = Math.max(...xs, ...ys)
    return {
      datasets: [
        { label: 'Test records', data: visibleScatter.map((r) => ({ x: Number(r.actual), y: Number(r.predicted) })), backgroundColor: 'rgba(99, 102, 241, 0.62)', borderColor: PALETTE.indigo, borderWidth: 1, pointRadius: 4, pointHoverRadius: 6 },
        { type: 'line', label: 'Perfect prediction', data: [{ x: low, y: low }, { x: high, y: high }], borderColor: PALETTE.rose, borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0, fill: false },
      ],
    }
  }, [visibleScatter])

  const scatterOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: true })
    options.interaction = { mode: 'nearest', intersect: true }
    options.scales = {
      x: { type: 'linear', title: axisTitle('Actual value', isDark), grid: { color: colors.grid, drawTicks: false }, border: { display: false }, ticks: { color: colors.muted, font: { size: 10.5 } } },
      y: { type: 'linear', title: axisTitle('Predicted value', isDark), grid: { color: colors.grid, drawTicks: false }, border: { display: false }, ticks: { color: colors.muted, font: { size: 10.5 } } },
    }
    options.plugins.tooltip.callbacks = { label: (ctx) => ` ${ctx.dataset.label}: actual ${Number(ctx.parsed.x).toFixed(3)}, predicted ${Number(ctx.parsed.y).toFixed(3)}` }
    return options
  }, [isDark, colors])

  const residualRows = useMemo(() => (charts.residuals || []).slice(0, chartLimit === 'all' ? undefined : Number(chartLimit)), [charts.residuals, chartLimit])

  const residualData = useMemo(() => {
    if (!residualRows.length) return null
    const ys = residualRows.map((r) => Number(r.residual))
    const low = Math.min(...ys)
    const high = Math.max(...ys)
    return {
      datasets: [
        { label: 'Residual (actual − predicted)', data: residualRows.map((r) => ({ x: Number(r.predicted), y: Number(r.residual) })), backgroundColor: 'rgba(20, 184, 166, 0.62)', borderColor: PALETTE.teal, borderWidth: 1, pointRadius: 4, pointHoverRadius: 6 },
        { type: 'line', label: 'Zero error', data: [{ x: Math.min(...residualRows.map((r) => Number(r.predicted))), y: 0 }, { x: Math.max(...residualRows.map((r) => Number(r.predicted))), y: 0 }], borderColor: PALETTE.rose, borderDash: [5, 4], borderWidth: 1.3, pointRadius: 0, fill: false },
      ],
    }
  }, [residualRows])

  const residualOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: true })
    options.interaction = { mode: 'nearest', intersect: true }
    options.scales = {
      x: { type: 'linear', title: axisTitle('Predicted value', isDark), grid: { color: colors.grid, drawTicks: false }, border: { display: false }, ticks: { color: colors.muted, font: { size: 10.5 } } },
      y: { type: 'linear', title: axisTitle('Residual (actual − predicted)', isDark), grid: { color: colors.grid, drawTicks: false }, border: { display: false }, ticks: { color: colors.muted, font: { size: 10.5 } } },
    }
    return options
  }, [isDark, colors])

  const distributionData = useMemo(() => {
    const dist = charts.distribution
    if (!dist?.labels?.length) return null
    return {
      labels: dist.labels,
      datasets: [
        { label: 'Actual', data: dist.actual || [], backgroundColor: PALETTE.indigo, borderRadius: 6, maxBarThickness: 22 },
        { label: 'Predicted', data: dist.predicted || [], backgroundColor: PALETTE.teal, borderRadius: 6, maxBarThickness: 22 },
      ],
    }
  }, [charts.distribution])

  const distributionOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: true })
    options.scales.y.beginAtZero = true
    options.scales.y.ticks.precision = 0
    options.scales.x.ticks.maxRotation = 30
    return options
  }, [isDark])

  const timeRows = charts.time_series || []
  const timeData = useMemo(() => {
    if (!timeRows.length || isClass) return null
    return {
      labels: timeRows.map((r) => {
        const date = new Date(r.time)
        return Number.isNaN(date.getTime()) ? String(r.time) : date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: '2-digit' })
      }),
      datasets: [
        { label: 'Actual', data: timeRows.map((r) => r.actual), borderColor: PALETTE.indigo, backgroundColor: PALETTE.lightIndigo, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, fill: false },
        { label: 'Predicted', data: timeRows.map((r) => r.predicted), borderColor: PALETTE.teal, backgroundColor: PALETTE.lightTeal, borderWidth: 2, borderDash: [5, 3], pointRadius: 0, pointHoverRadius: 4, tension: 0.25, fill: false },
      ],
    }
  }, [timeRows, isClass])

  const timeOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: true })
    options.scales.x.ticks.maxTicksLimit = 8
    options.scales.y.title = axisTitle(run?.target_column || 'Target', isDark)
    return options
  }, [isDark, run])

  const rocData = useMemo(() => {
    const roc = charts.roc
    if (!roc?.fpr?.length) return null
    return {
      labels: roc.fpr.map((v) => v.toFixed(2)),
      datasets: [
        { label: `ROC curve (AUC ${formatNumber(roc.auc, 3)})`, data: roc.tpr, borderColor: PALETTE.indigo, backgroundColor: 'rgba(99,102,241,0.12)', fill: true, tension: 0.25, pointRadius: 0, borderWidth: 2.4 },
        { label: 'Random guess', data: roc.fpr, borderColor: colors.muted, borderDash: [6, 4], borderWidth: 1.3, pointRadius: 0, fill: false },
      ],
    }
  }, [charts.roc, colors.muted])

  const rocOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: true })
    options.scales = {
      x: { type: 'linear', min: 0, max: 1, title: axisTitle('False positive rate', isDark), grid: { color: colors.grid, drawTicks: false }, border: { display: false }, ticks: { color: colors.muted, font: { size: 10.5 } } },
      y: { type: 'linear', min: 0, max: 1, title: axisTitle('True positive rate', isDark), grid: { color: colors.grid, drawTicks: false }, border: { display: false }, ticks: { color: colors.muted, font: { size: 10.5 } } },
    }
    return options
  }, [isDark, colors])

  // ---------------- actions ----------------
  const makeReport = async (format) => {
    setReportBusy(format)
    try {
      const report = await api.post(`/api/reports/training/${run.id}${buildQuery({ format })}`)
      await downloadFile(report.download_url, report.filename)
      toast.success('Report ready', `The ${format === 'pdf' ? 'PDF' : 'Excel'} report was generated and downloaded.`)
    } catch (err) {
      toast.error('Could not generate report', errorMessage(err))
    } finally {
      setReportBusy('')
    }
  }

  const confirmDelete = async () => {
    setDeleting(true)
    try {
      await api.delete(`/api/trainings/${run.id}`)
      toast.success('Training run deleted', run.name)
      navigate('/models')
    } catch (err) {
      toast.error('Could not delete training run', errorMessage(err))
      setDeleteOpen(false)
    } finally {
      setDeleting(false)
    }
  }

  const runDrift = async () => {
    if (!driftDatasetId) {
      toast.warning('Choose a dataset', 'Select a dataset to compare with the training data.')
      return
    }
    setDriftLoading(true)
    try {
      const result = await api.post(`/api/trainings/${run.id}/drift`, { dataset_id: driftDatasetId })
      setDrift(result)
      toast.info('Drift check complete', `${result.dataset_name}: ${DRIFT_LABELS[result.status] || result.status}`)
    } catch (err) {
      toast.error('Drift check failed', errorMessage(err))
    } finally {
      setDriftLoading(false)
    }
  }

  if (loading) return <PageLoader label="Loading model evaluation…" />
  if (error || !run) {
    return (
      <div>
        <PageHeader backTo="/models" backLabel="All models" title="Model evaluation" />
        <ErrorState message={error || 'Training run not found.'} onRetry={load} />
      </div>
    )
  }

  const gap = summary.overfit_gap
  const metricCards = (isClass ? CLASS_METRICS : REG_METRICS).map((item) => ({
    ...item,
    test: bestMetrics[item.key],
    train: bestTrain[item.key],
  }))

  const primaryScore = summary.best_test_score
  const preprocessingRows = [
    ['Rows in source file', formatNumber(preprocessing.rows_raw, 0)],
    ['Rows after cleaning', formatNumber(preprocessing.rows_after_cleaning, 0)],
    ['Rows used for training and testing', formatNumber(preprocessing.rows_used, 0)],
    ['Train rows', formatNumber(preprocessing.train_rows, 0)],
    ['Test rows', `${formatNumber(preprocessing.test_rows, 0)} (${preprocessing.test_pct ?? '—'}%)`],
    ['Duplicate rows removed', formatNumber(preprocessing.duplicates_removed, 0)],
    ['Missing cells (before → after)', `${formatNumber(preprocessing.missing_cells_before, 0)} → ${formatNumber(preprocessing.missing_cells_after_cleaning, 0)}`],
    ['Columns dropped', (preprocessing.columns_dropped || []).join(', ') || 'None'],
    ['Numeric features', (preprocessing.features_numeric || []).join(', ') || 'None'],
    ['Categorical features', (preprocessing.features_categorical || []).join(', ') || 'None'],
    ['Skipped models', (preprocessing.skipped_models || []).join('; ') || 'None'],
    ['Split', preprocessing.split],
    ['Imputation', preprocessing.imputation],
    ['Tuning', preprocessing.tuning],
    ['Selection rule', preprocessing.selection_rule],
    ['Cross-validation folds', String(preprocessing.cv_folds ?? '—')],
  ]

  return (
    <div>
      <PageHeader
        backTo="/models"
        backLabel="All models"
        eyebrow={isClass ? 'Classification evaluation' : 'Regression evaluation'}
        title={run.name}
        description={`Dataset: ${run.dataset?.name || 'deleted'} · Target: ${run.target_column} · Trained ${formatDate(run.completed_at || run.created_at, true)}`}
        actions={
          <>
            <Button variant="secondary" icon={FileText} loading={reportBusy === 'pdf'} disabled={Boolean(reportBusy)} onClick={() => makeReport('pdf')}>PDF report</Button>
            <Button variant="secondary" icon={FileSpreadsheet} loading={reportBusy === 'excel'} disabled={Boolean(reportBusy)} onClick={() => makeReport('excel')}>Excel report</Button>
            <Link to={`/predict?model=${run.best_model_id || ''}`} className="btn-primary"><Zap className="h-4 w-4" /> Predict with this model</Link>
            <button type="button" onClick={() => setDeleteOpen(true)} className="btn-ghost px-2.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-300" title="Delete training run" aria-label="Delete training run"><Trash2 className="h-4 w-4" /></button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Badge tone={isClass ? 'teal' : 'indigo'}>{isClass ? 'Classification' : 'Regression'}</Badge>
        <Badge tone="violet" icon={BrainCircuit}>{run.model_count || run.models.length} models compared</Badge>
        <Badge tone={run.tune ? 'emerald' : 'slate'} icon={FlaskConical}>{run.tune ? 'Hyperparameter tuning on' : 'Default settings'}</Badge>
        <Badge tone="slate" icon={Layers}>{run.model_mode === 'auto' ? 'Automatic model selection' : 'Manual model selection'}</Badge>
        {run.time_column ? <Badge tone="amber">Time column: {run.time_column}</Badge> : null}
      </div>

      {/* Hero */}
      <Card className="relative mb-5 overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-violet-500 to-teal-400" />
        <div className="grid gap-6 p-5 sm:p-7 xl:grid-cols-[1.2fr_1fr]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="emerald" icon={CheckCircle2}>Selected model</Badge>
              <span className="text-xs text-slate-400">chosen by highest mean cross-validation score</span>
            </div>
            <h2 className="mt-3 font-display text-[28px] font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-[34px]">{best?.name || run.best_model_name}</h2>
            <div className="mt-5 grid max-w-xl grid-cols-2 gap-4 sm:grid-cols-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Test {isClass ? 'accuracy' : 'R²'}</p>
                <p className="mt-1 font-display text-[22px] font-extrabold text-slate-900 dark:text-white">{fmtMetric(isClass ? 'accuracy' : 'r2', primaryScore, isClass)}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">Held-out test set</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">CV mean ± std</p>
                <p className="mt-1 font-display text-[22px] font-extrabold text-slate-900 dark:text-white">{formatNumber(summary.best_cv_mean, 4)}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">± {formatNumber(summary.best_cv_std, 4)} across {preprocessing.cv_folds} folds</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Train → CV gap</p>
                <p className={`mt-1 font-display text-[22px] font-extrabold ${gap !== null && gap !== undefined && gap > 0.12 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>{gap === null || gap === undefined ? '—' : formatNumber(gap, 4)}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{gap !== null && gap !== undefined && gap > 0.12 ? 'Possible overfitting' : 'No strong overfitting sign'}</p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {isClass ? (
                <>
                  <Badge tone="indigo">F1 {fmtMetric('f1', bestMetrics.f1, true)}</Badge>
                  <Badge tone="violet">ROC-AUC {fmtMetric('roc_auc', bestMetrics.roc_auc, true)}</Badge>
                  <Badge tone="slate">{summary.classes?.length || 0} classes</Badge>
                </>
              ) : (
                <>
                  <Badge tone="indigo">RMSE {formatNumber(bestMetrics.rmse, 4)}</Badge>
                  <Badge tone="violet">MAE {formatNumber(bestMetrics.mae, 4)}</Badge>
                  <Badge tone="slate" icon={Target}>± {formatNumber(summary.residual_std ? summary.residual_std * 1.96 : null, 3)} prediction interval</Badge>
                </>
              )}
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-center rounded-2xl border border-brand-200/60 bg-gradient-to-br from-brand-50/80 to-teal-50/50 p-5 dark:border-brand-500/20 dark:from-brand-500/10 dark:to-teal-500/[0.05]">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-brand-300"><Sparkles className="h-4 w-4" /> Why this model won</div>
            <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{run.explanation}</p>
          </div>
        </div>
      </Card>

      <Tabs
        className="mb-5"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'performance', label: 'Performance', icon: Gauge },
          { id: 'charts', label: 'Visualizations', icon: BarChart3 },
          { id: 'explain', label: 'Explainability', icon: ListTree },
          { id: 'data', label: 'Data & drift', icon: Layers },
        ]}
      />

      {/* ---------------- PERFORMANCE ---------------- */}
      {tab === 'performance' ? (
        <div className="space-y-5">
          <div>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div><h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">Evaluation metrics</h3><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Held-out test scores next to training scores for the selected model. A large gap suggests overfitting.</p></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {metricCards.map((metric) => (
                <Card key={metric.key} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{metric.label}</p>
                    <span className="group relative">
                      <Info className="h-3.5 w-3.5 text-slate-300 dark:text-slate-600" />
                      <span className="pointer-events-none absolute right-0 top-5 z-20 hidden w-52 rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-white shadow-xl group-hover:block dark:bg-slate-700">{metric.help}</span>
                    </span>
                  </div>
                  <p className="mt-2 font-display text-[25px] font-extrabold leading-none text-slate-900 dark:text-white">{fmtMetric(metric.key, metric.test, isClass)}</p>
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800">
                    <div className="flex items-center justify-between"><span className="text-slate-400">Test (held out)</span><span className="font-semibold text-slate-700 dark:text-slate-200">{fmtMetric(metric.key, metric.test, isClass)}</span></div>
                    <div className="flex items-center justify-between"><span className="text-slate-400">Train</span><span className="font-semibold text-slate-600 dark:text-slate-300">{fmtMetric(metric.key, metric.train, isClass)}</span></div>
                  </div>
                </Card>
              ))}
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500"><Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> Higher is better for accuracy, precision, recall, F1, ROC-AUC and R². Lower is better for MAE, MSE, RMSE and MAPE.</p>
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div><h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Model comparison</h3><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Sorted by cross-validation mean. The test column is an independent estimate on data not used for tuning or selection.</p></div>
              <Badge tone="indigo">{run.models.length} models</Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800">
                    <th className="th">Model</th><th className="th">{isClass ? 'Test accuracy' : 'Test R²'}</th><th className="th">CV mean ± std</th><th className="th">{isClass ? 'Train accuracy' : 'Train R²'}</th><th className="th">Train − CV gap</th>
                    {isClass ? <><th className="th">F1</th><th className="th">ROC-AUC</th></> : <><th className="th">RMSE</th><th className="th">MAE</th></>}
                    <th className="th">Hyperparameters</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {sortedModels.map((m) => {
                    const testScore = isClass ? m.metrics?.accuracy : m.metrics?.r2
                    const trainScore = isClass ? m.train_metrics?.accuracy : m.train_metrics?.r2
                    const modelGap = m.cv?.train_mean !== null && m.cv?.train_mean !== undefined && m.cv?.mean !== null && m.cv?.mean !== undefined ? m.cv.train_mean - m.cv.mean : null
                    const params = Object.entries(m.params || {})
                    return (
                      <tr key={m.id} className={m.is_best ? 'bg-brand-50/60 dark:bg-brand-500/[0.07]' : 'transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30'}>
                        <td className="td">
                          <div className="flex items-start gap-2">
                            {m.is_best ? <span className="mt-0.5 text-amber-500" title="Selected model">★</span> : <span className="mt-0.5 h-3.5 w-3.5" />}
                            <div><p className="font-semibold text-slate-900 dark:text-white">{m.name}</p>{m.is_best ? <Badge tone="emerald" className="mt-1.5">Selected</Badge> : null}</div>
                          </div>
                        </td>
                        <td className="td"><div className="w-28"><ScoreBar value={Math.max(0, Math.min(100, (Number(testScore) || 0) * 100))} color={isClass ? 'bg-teal-500' : 'bg-violet-500'} label={fmtMetric(isClass ? 'accuracy' : 'r2', testScore, isClass)} /></div></td>
                        <td className="td whitespace-nowrap tabular-nums"><span className="font-semibold text-slate-800 dark:text-slate-100">{formatNumber(m.cv?.mean, 4)}</span> <span className="text-xs text-slate-400">± {formatNumber(m.cv?.std, 4)}</span></td>
                        <td className="td tabular-nums">{fmtMetric(isClass ? 'accuracy' : 'r2', trainScore, isClass)}</td>
                        <td className={`td tabular-nums ${modelGap !== null && modelGap > 0.12 ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}`}>{modelGap === null ? '—' : formatNumber(modelGap, 4)}</td>
                        {isClass ? <><td className="td tabular-nums">{fmtMetric('f1', m.metrics?.f1, true)}</td><td className="td tabular-nums">{fmtMetric('roc_auc', m.metrics?.roc_auc, true)}</td></> : <><td className="td tabular-nums">{formatNumber(m.metrics?.rmse, 4)}</td><td className="td tabular-nums">{formatNumber(m.metrics?.mae, 4)}</td></>}
                        <td className="td max-w-[220px]">
                          {params.length ? <div className="flex flex-wrap gap-1">{params.slice(0, 4).map(([key, value]) => <span key={key} className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">{key}={String(value).slice(0, 14)}</span>)}</div> : <span className="text-xs text-slate-400">Default settings</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card className="overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Cross-validation results</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{preprocessing.cv_folds}-fold cross-validation on the training split. Scoring: <span className="font-mono">{best?.cv?.scoring || '—'}</span>.</p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {cvTable.map((m) => (
                  <div key={m.id} className="px-5 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{m.name} {m.is_best ? <span className="text-amber-500">★</span> : null}</p>
                      <p className="flex-shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">mean <strong className="text-slate-800 dark:text-slate-100">{formatNumber(m.cv?.mean, 4)}</strong> · std {formatNumber(m.cv?.std, 4)}</p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {(m.cv?.folds || []).map((fold, index) => (
                        <span key={index} className="rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-medium tabular-nums text-slate-600 ring-1 ring-inset ring-slate-200/70 dark:bg-slate-800/60 dark:text-slate-300 dark:ring-slate-700">Fold {index + 1}: {formatNumber(fold, 4)}</span>
                      ))}
                      <span className="ml-auto text-[11px] text-slate-400">train CV mean {formatNumber(m.cv?.train_mean, 4)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">How to read these results</h3>
              <ul className="mt-4 space-y-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li className="flex gap-3"><CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-teal-500" /><span><strong className="text-slate-800 dark:text-slate-100">Selection uses CV, not the test set.</strong> The best model has the highest mean cross-validation score on the training split.</span></li>
                <li className="flex gap-3"><CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-teal-500" /><span><strong className="text-slate-800 dark:text-slate-100">Test scores are held out.</strong> Imputation, scaling, encoding, tuning and model choice never see the test rows.</span></li>
                <li className="flex gap-3"><AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-500" /><span><strong className="text-slate-800 dark:text-slate-100">Real-world scores can be lower.</strong> New data may differ from the historical data used here. Check drift when new data arrives.</span></li>
                <li className="flex gap-3"><Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand-500" /><span><strong className="text-slate-800 dark:text-slate-100">No model guarantees 100% accuracy.</strong> Metrics are estimates. Use the confusion matrix and limitations to judge whether the model fits your use case.</span></li>
              </ul>
            </Card>
          </div>
        </div>
      ) : null}

      {/* ---------------- VISUALIZATIONS ---------------- */}
      {tab === 'charts' ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <ChartCard className="lg:col-span-2" title="Model comparison: cross-validation vs test vs train" subtitle="Grouped scores for every algorithm. Large train–CV gaps point to overfitting." chartRef={scoreRef} filename="model-comparison.png">
            <ChartCanvas type="bar" data={comparisonData} options={comparisonOptions} chartRef={scoreRef} height="h-80" />
          </ChartCard>

          {isClass ? (
            <>
              <ChartCard title="Confusion matrix" subtitle="Held-out test set. Correct predictions are on the diagonal.">
                <ConfusionMatrixView labels={charts.confusion_matrix?.labels || []} matrix={charts.confusion_matrix?.matrix || []} />
              </ChartCard>
              <ChartCard title="ROC curve" subtitle="True positive rate vs false positive rate for the positive class." chartRef={rocRef} filename="roc-curve.png">
                {!rocData ? <ChartEmpty message="The ROC curve needs a binary target with probability outputs." /> : <ChartCanvas type="line" data={rocData} options={rocOptions} chartRef={rocRef} height="h-72" />}
              </ChartCard>
            </>
          ) : (
            <>
              <ChartCard title="Actual vs predicted" subtitle="Held-out test records. Points near the dashed line are accurate." chartRef={actualRef} filename="actual-vs-predicted.png" actions={<select className="input w-auto py-1.5 text-xs" value={chartLimit} onChange={(event) => setChartLimit(event.target.value)} aria-label="Number of points to show"><option value="50">First 50</option><option value="100">First 100</option><option value="all">All ({scatterRows.length})</option></select>}>
                {!scatterData ? <ChartEmpty message="No test predictions are available." /> : <ChartCanvas type="scatter" data={scatterData} options={scatterOptions} chartRef={actualRef} height="h-80" />}
              </ChartCard>
              <ChartCard title="Residual plot" subtitle="Difference between actual and predicted values. A random spread around zero is healthy." chartRef={residualRef} filename="residuals.png">
                {!residualData ? <ChartEmpty message="No residual data is available." /> : <ChartCanvas type="scatter" data={residualData} options={residualOptions} chartRef={residualRef} height="h-80" />}
              </ChartCard>
            </>
          )}

          <ChartCard title="Actual vs predicted distribution" subtitle="How the model's predictions compare with the real test values." chartRef={distributionRef} filename="distribution.png">
            {!distributionData ? <ChartEmpty message="No distribution data is available." /> : <ChartCanvas type="bar" data={distributionData} options={distributionOptions} chartRef={distributionRef} height="h-80" />}
          </ChartCard>

          <ChartCard title="Feature importance" subtitle="Permutation importance: how much the test score drops when a feature is shuffled." chartRef={importanceRef} filename="feature-importance.png">
            {!importanceData ? <ChartEmpty message="Feature importance could not be computed for this run." /> : <ChartCanvas type="bar" data={importanceData} options={importanceOptions} chartRef={importanceRef} height="h-80" />}
          </ChartCard>

          <ChartCard className="lg:col-span-2" title="Time-series forecast" subtitle="Actual and predicted test values in time order (available when a time column was selected)." chartRef={timeRef} filename="time-series.png">
            {!timeData ? (
              <ChartEmpty message={isClass ? 'Time-series line charts are available for regression runs.' : 'No time column was selected for this run. Retrain with a time column to see this chart.'} />
            ) : (
              <ChartCanvas type="line" data={timeData} options={timeOptions} chartRef={timeRef} height="h-80" />
            )}
          </ChartCard>

          <Card className="p-5 lg:col-span-2">
            <div className="mb-4"><h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Correlation heatmap</h3><p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Pearson correlation between numeric columns in the cleaned training data. A strong link to the target can help; strong links between inputs can mean redundancy.</p></div>
            <CorrelationHeatmap columns={charts.correlation?.columns || []} matrix={charts.correlation?.matrix || []} />
          </Card>
        </div>
      ) : null}

      {/* ---------------- EXPLAINABILITY ---------------- */}
      {tab === 'explain' ? (
        <div className="space-y-5">
          <Callout tone="indigo" icon={Sparkles} title="Why the selected model performs best">
            {run.explanation}
          </Callout>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Global feature importance" subtitle="Which inputs matter most to the selected model across the test set." chartRef={importanceRef} filename="feature-importance.png">
              {!importanceData ? <ChartEmpty message="Feature importance is not available for this run." /> : <ChartCanvas type="bar" data={importanceData} options={importanceOptions} chartRef={importanceRef} height="h-[340px]" />}
            </ChartCard>
            <Card className="overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800"><h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Feature importance ranking</h3><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Plain-language reading of each feature's effect on the test score.</p></div>
              {!importance.length ? (
                <div className="p-5"><ChartEmpty message="No importance values are available." /></div>
              ) : (
                <div className="max-h-[340px] overflow-y-auto">
                  <table className="w-full text-left">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80"><tr><th className="th !py-2.5">#</th><th className="th !py-2.5">Feature</th><th className="th !py-2.5">Score drop</th><th className="th !py-2.5">What it means</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {importance.slice(0, 10).map((item, index) => {
                        const value = Number(item.importance)
                        return (
                          <tr key={item.feature}>
                            <td className="td !py-2.5 text-xs text-slate-400">{index + 1}</td>
                            <td className="td !py-2.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">{item.feature}</td>
                            <td className={`td !py-2.5 tabular-nums ${value > 0 ? 'text-brand-600 dark:text-brand-300' : 'text-rose-600 dark:text-rose-300'}`}>{formatNumber(value, 4)}</td>
                            <td className="td !py-2.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{value > 0 ? `The score drops by about ${value.toFixed(4)} when this feature is shuffled.` : 'Shuffling this feature did not lower the score. It may add noise or be redundant.'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Card className="p-5">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><ListTree className="h-5 w-5" /></div>
              <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">Global importance</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">Permutation importance asks: how much does the test score drop if one feature is randomly shuffled? It works for any model and is measured on held-out data. It shows what the model uses, not what causes the outcome.</p>
            </Card>
            <Card className="p-5">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-300"><Sparkles className="h-5 w-5" /></div>
              <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">Local explanations</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">On the Predict page, each input is replaced by a typical training value, one at a time, and the prediction is recalculated. The change shows how far that input pushed this specific result up or down (LIME-style perturbation). Contributions are approximate because inputs can interact.</p>
              <Link to={`/predict?model=${run.best_model_id || ''}`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Explain a prediction <ArrowRight className="h-4 w-4" /></Link>
            </Card>
            <Card className="p-5">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"><ShieldCheck className="h-5 w-5" /></div>
              <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">Use explanations with care</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">Importance is measured for this model and this dataset. Correlated features can share or hide each other's effect. Do not treat a high importance score as proof of cause and effect.</p>
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card className="p-5">
              <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white"><AlertTriangle className="h-4 w-4 text-amber-500" /> Limitations</h3>
              <ul className="mt-3 space-y-2.5">
                {(run.limitations || []).map((item, index) => <li key={index} className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300"><span className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-amber-400" />{item}</li>)}
              </ul>
            </Card>
            <Card className="p-5">
              <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white"><TrendingUp className="h-4 w-4 text-teal-500" /> Recommendations</h3>
              <ul className="mt-3 space-y-2.5">
                {(run.recommendations || []).map((item, index) => <li key={index} className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300"><span className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-teal-400" />{item}</li>)}
              </ul>
            </Card>
          </div>
        </div>
      ) : null}

      {/* ---------------- DATA & DRIFT ---------------- */}
      {tab === 'data' ? (
        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Preprocessing & training setup</h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Exactly how the data was cleaned, split and used. This information is also saved in the PDF and Excel reports.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {preprocessingRows.map(([label, value]) => (
                    <tr key={label} className="align-top">
                      <td className="w-64 px-5 py-3 text-sm font-semibold text-slate-600 dark:text-slate-300">{label}</td>
                      <td className="px-5 py-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{value === null || value === undefined || value === '' ? '—' : String(value)}</td>
                    </tr>
                  ))}
                  {(preprocessing.excluded_columns || []).length ? (
                    <tr className="align-top">
                      <td className="w-64 px-5 py-3 text-sm font-semibold text-slate-600 dark:text-slate-300">Excluded from auto features</td>
                      <td className="px-5 py-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                        <ul className="space-y-1">{preprocessing.excluded_columns.map((item) => <li key={item.column}><span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">{item.column}</span> — {item.reason}</li>)}</ul>
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="max-w-2xl">
                <div className="flex items-center gap-2">
                  <div className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"><Activity className="h-4 w-4" /></div>
                  <div><h3 className="font-display text-base font-bold text-slate-900 dark:text-white">Model drift monitor</h3><p className="text-xs text-slate-500 dark:text-slate-400">Check whether new data looks different from the data the model learned from.</p></div>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Choose a dataset (for example, a newer upload) and compare its feature distributions with the training data. Drift does not always mean the model is wrong, but significant change is a reason to review and retrain.
                </p>
              </div>
              <div className="flex w-full flex-col gap-2.5 sm:flex-row lg:w-auto">
                <select className="input min-w-[220px] sm:w-auto" value={driftDatasetId} onChange={(event) => setDriftDatasetId(event.target.value)} aria-label="Dataset to compare">
                  {!datasets.length ? <option value="">No datasets available</option> : null}
                  {datasets.map((ds) => <option key={ds.id} value={ds.id}>{ds.name}{ds.id === run.dataset_id ? ' · training data' : ''}</option>)}
                </select>
                <Button icon={RefreshCw} loading={driftLoading} onClick={runDrift} disabled={!driftDatasetId || driftLoading}>{driftLoading ? 'Checking drift…' : 'Run drift check'}</Button>
              </div>
            </div>

            {drift ? (
              <div className="mt-5 space-y-4">
                <Callout tone={DRIFT_TONES[drift.status] || 'slate'} title={`${DRIFT_LABELS[drift.status] || drift.status} · ${drift.dataset_name} vs training data`}>
                  {drift.message}
                </Callout>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Drift status</p><p className="mt-1 text-sm font-bold capitalize text-slate-900 dark:text-white">{drift.status}</p></div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Maximum PSI</p><p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">{formatNumber(drift.max_psi, 4)}</p></div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/40"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">New records checked</p><p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">{formatNumber(drift.sample_size, 0)}</p></div>
                </div>
                {drift.missing_columns?.length ? <Callout tone="amber" icon={AlertTriangle}>These training features were not present in the new dataset, so they were not checked: {drift.missing_columns.join(', ')}. Predictions would treat them as missing values.</Callout> : null}
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full min-w-[760px] text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/60"><tr><th className="th">Feature</th><th className="th">Type</th><th className="th">PSI</th><th className="th">Level</th><th className="th">What changed</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {(drift.features || []).map((item) => (
                        <tr key={item.feature}>
                          <td className="td font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">{item.feature}</td>
                          <td className="td"><Badge tone={item.kind === 'numeric' ? 'indigo' : 'teal'}>{item.kind}</Badge></td>
                          <td className="td tabular-nums font-semibold">{item.psi === null || item.psi === undefined ? '—' : formatNumber(item.psi, 4)}</td>
                          <td className="td"><Badge tone={DRIFT_TONES[item.level] || 'slate'}>{item.level === 'unknown' ? 'No data' : DRIFT_LABELS[item.level] || item.level}</Badge></td>
                          <td className="td text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            {item.note}
                            {item.kind === 'numeric' && item.reference_mean !== undefined ? <span className="ml-1 text-slate-400">Training mean {formatNumber(item.reference_mean, 2)} → new mean {formatNumber(item.new_mean, 2)}.</span> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">{drift.method}</p>
              </div>
            ) : (
              <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-slate-400 dark:border-slate-800 dark:text-slate-500">
                No drift check has been run for this training run yet. Pick a dataset and select <strong>Run drift check</strong>.
              </div>
            )}
          </Card>
        </div>
      ) : null}

      <Modal
        open={deleteOpen}
        onClose={() => !deleting && setDeleteOpen(false)}
        title="Delete this training run?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteOpen(false)} disabled={deleting}>Keep run</Button>
            <Button variant="danger" icon={Trash2} loading={deleting} onClick={confirmDelete}>Delete permanently</Button>
          </>
        }
      >
        <Callout tone="amber" title="Saved models and predictions will be removed">
          <strong>{run.name}</strong>, its model files and its prediction history entries will be deleted. This cannot be undone.
        </Callout>
      </Modal>
    </div>
  )
}
