import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  History as HistoryIcon,
  Info,
  Lightbulb,
  Minus,
  Table2,
  Target,
  TrendingDown,
  TrendingUp,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react'
import { ChartCanvas, ChartCard, ChartEmpty } from '../components/charts.jsx'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, PageHeader, PageLoader, Spinner, Tabs } from '../components/ui.jsx'
import { useTheme } from '../context/ThemeContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, buildQuery, downloadBlob, downloadFile, errorMessage } from '../lib/api.js'
import { axisTitle, baseOptions, chartColors, PALETTE } from '../lib/charts.js'
import { classNames, formatDate, formatNumber, formatPercent } from '../lib/format.js'

function fmtValue(value) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return String(value)
  const abs = Math.abs(number)
  if (abs >= 1000) return number.toLocaleString(undefined, { maximumFractionDigits: 2 })
  if (abs >= 1) return number.toLocaleString(undefined, { maximumFractionDigits: 3 })
  return number.toLocaleString(undefined, { maximumFractionDigits: 5 })
}

function typicalValues(features = []) {
  return Object.fromEntries(features.map((f) => [f.name, f.typical === null || f.typical === undefined ? '' : String(f.typical)]))
}

function csvCell(value) {
  if (value === null || value === undefined) return ''
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function buildBatchCsv(rows, featureNames) {
  const headers = ['row', ...featureNames, 'prediction', 'confidence', 'interval_lower', 'interval_upper', 'actual', 'error']
  const lines = [headers.join(',')]
  rows.forEach((row) => {
    const values = [
      row.row,
      ...featureNames.map((name) => row.inputs?.[name]),
      row.task_type === 'regression' ? row.value : row.label,
      row.confidence,
      row.interval_lower,
      row.interval_upper,
      row.actual,
      row.error,
    ]
    lines.push(values.map(csvCell).join(','))
  })
  return lines.join('\n')
}

function FactorIcon({ direction }) {
  if (direction === 'increases') return <TrendingUp className="h-4 w-4 text-teal-600 dark:text-teal-300" />
  if (direction === 'decreases') return <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-300" />
  return <Minus className="h-4 w-4 text-slate-400" />
}

export default function Predict() {
  const [searchParams] = useSearchParams()
  const toast = useToast()
  const { isDark } = useTheme()
  const colors = chartColors(isDark)
  const initialModel = searchParams.get('model')

  const [models, setModels] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modelId, setModelId] = useState('')
  const [tab, setTab] = useState('single')

  const [values, setValues] = useState({})
  const [formError, setFormError] = useState('')
  const [predicting, setPredicting] = useState(false)
  const [result, setResult] = useState(null)
  const [showAllFactors, setShowAllFactors] = useState(false)
  const [actualValue, setActualValue] = useState('')
  const [actualBusy, setActualBusy] = useState(false)
  const [reportBusy, setReportBusy] = useState('')
  const explanationRef = useRef(null)
  const resultRef = useRef(null)

  const [batchFile, setBatchFile] = useState(null)
  const [batchError, setBatchError] = useState('')
  const [batchLoading, setBatchLoading] = useState(false)
  const [batchResult, setBatchResult] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [tableQuery, setTableQuery] = useState('')
  const [tableVisible, setTableVisible] = useState(25)
  const batchInputRef = useRef(null)
  const batchRef = useRef(null)

  const loadModels = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.get('/api/predictions/available-models')
      const items = data.items || []
      setModels(items)
      setModelId((current) => {
        if (current && items.some((m) => m.id === current)) return current
        if (initialModel && items.some((m) => m.id === initialModel)) return initialModel
        return items.find((m) => !m.load_error)?.id || items[0]?.id || ''
      })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [initialModel])

  useEffect(() => {
    loadModels()
  }, [loadModels])

  const model = useMemo(() => models.find((m) => m.id === modelId) || null, [models, modelId])
  const isClass = model?.task_type === 'classification'
  const features = model?.features || []

  useEffect(() => {
    setValues(typicalValues(model?.features || []))
    setResult(null)
    setFormError('')
    setShowAllFactors(false)
    setActualValue('')
    setBatchResult(null)
    setBatchFile(null)
    setBatchError('')
  }, [modelId]) // eslint-disable-line react-hooks/exhaustive-deps

  const setField = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    if (formError) setFormError('')
  }

  const useTypical = () => {
    setValues(typicalValues(features))
    setFormError('')
  }

  const predictSingle = async (event) => {
    event.preventDefault()
    if (!model) return
    if (model.load_error) {
      setFormError('This model file is missing. Train the model again before predicting.')
      return
    }
    const inputs = {}
    for (const feature of features) {
      const raw = values[feature.name]
      if (feature.kind === 'numeric') {
        if (raw === '' || raw === null || raw === undefined) {
          setFormError(`Enter a number for “${feature.name}”.`)
          return
        }
        const number = Number(raw)
        if (!Number.isFinite(number)) {
          setFormError(`“${feature.name}” must be a valid number.`)
          return
        }
        inputs[feature.name] = number
      } else {
        inputs[feature.name] = raw === undefined || raw === null ? '' : String(raw)
      }
    }
    setPredicting(true)
    setFormError('')
    try {
      const data = await api.post('/api/predictions/single', { model_id: model.id, inputs })
      setResult(data)
      setShowAllFactors(false)
      setActualValue('')
      toast.success('Prediction generated', isClass ? `Predicted class: ${data.prediction.label}` : `Predicted ${model.target_column}: ${fmtValue(data.prediction.value)}`)
      window.setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80)
    } catch (err) {
      setFormError(errorMessage(err))
      toast.error('Prediction failed', errorMessage(err))
    } finally {
      setPredicting(false)
    }
  }

  const addActual = async () => {
    if (!result) return
    if (actualValue === '' || actualValue === null) {
      toast.warning('Enter an actual value', 'Type the real outcome to compare it with the prediction.')
      return
    }
    setActualBusy(true)
    try {
      const actual = isClass ? String(actualValue) : Number(actualValue)
      if (!isClass && !Number.isFinite(actual)) {
        toast.error('Invalid actual value', 'The actual value must be a number for regression.')
        return
      }
      const updated = await api.post(`/api/predictions/${result.id}/actual`, { actual })
      setResult(updated)
      setActualValue('')
      toast.success('Actual value saved', 'The prediction and actual value are now compared in your history.')
    } catch (err) {
      toast.error('Could not save actual value', errorMessage(err))
    } finally {
      setActualBusy(false)
    }
  }

  const makePredictionReport = async (predictionId, format) => {
    setReportBusy(format)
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

  const chooseBatchFile = (file) => {
    if (!file) return
    const ext = file.name.split('.').pop()?.toLowerCase()
    if (!['csv', 'xlsx', 'json'].includes(ext)) {
      setBatchError('Unsupported file type. Use CSV, XLSX or JSON.')
      return
    }
    if (file.size > 15 * 1024 * 1024) {
      setBatchError('The file is larger than 15 MB. Split it into smaller files.')
      return
    }
    setBatchError('')
    setBatchFile(file)
  }

  const runBatch = async () => {
    if (!model) return
    if (!batchFile) {
      setBatchError('Choose a CSV, XLSX or JSON file first.')
      return
    }
    if (model.load_error) {
      setBatchError('This model file is missing. Train the model again before predicting.')
      return
    }
    setBatchLoading(true)
    setBatchError('')
    try {
      const form = new FormData()
      form.append('file', batchFile)
      form.append('model_id', model.id)
      const data = await api.upload('/api/predictions/batch', form)
      setBatchResult(data)
      setTableQuery('')
      setTableVisible(25)
      toast.success('Batch prediction complete', `${data.summary?.count ?? data.prediction?.length ?? 0} rows predicted with ${model.name}.`)
      window.setTimeout(() => batchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
    } catch (err) {
      setBatchError(errorMessage(err))
      toast.error('Batch prediction failed', errorMessage(err))
    } finally {
      setBatchLoading(false)
    }
  }

  const singleChart = useMemo(() => {
    if (!result?.explanations?.length) return null
    const rows = [...result.explanations].slice(0, 7).reverse()
    return {
      labels: rows.map((e) => (e.feature.length > 22 ? `${e.feature.slice(0, 21)}…` : e.feature)),
      datasets: [
        {
          label: isClass ? 'Probability change (pts)' : `Change in ${model?.target_column || 'prediction'}`,
          data: rows.map((e) => (isClass ? Number(e.contribution) * 100 : Number(e.contribution))),
          backgroundColor: rows.map((e) => (Number(e.contribution) >= 0 ? PALETTE.teal : PALETTE.rose)),
          borderRadius: 6,
          maxBarThickness: 22,
        },
      ],
    }
  }, [result, isClass, model])

  const singleChartOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: false })
    options.indexAxis = 'y'
    options.scales = {
      x: { ...options.scales.y, beginAtZero: true, title: axisTitle(isClass ? 'Change in predicted probability (percentage points)' : 'Change in predicted value', isDark) },
      y: { ...options.scales.x, grid: { display: false }, ticks: { color: colors.text, font: { size: 10.5, family: 'Inter' }, autoSkip: false } },
    }
    options.plugins.tooltip.callbacks = { label: (ctx) => ` ${Number(ctx.parsed.x) >= 0 ? '+' : ''}${Number(ctx.parsed.x).toFixed(3)}${isClass ? ' pts' : ''}` }
    return options
  }, [isDark, isClass, colors.text])

  const batchRows = batchResult?.prediction || []
  const batchFeatureNames = features.map((f) => f.name)
  const filteredBatchRows = useMemo(() => {
    const needle = tableQuery.trim().toLowerCase()
    if (!needle) return batchRows
    return batchRows.filter((row) => JSON.stringify(row).toLowerCase().includes(needle))
  }, [batchRows, tableQuery])

  if (loading) return <PageLoader label="Loading your trained models…" />

  if (error) {
    return (
      <div>
        <PageHeader eyebrow="Prediction studio" title="Make a prediction" />
        <ErrorState message={error} onRetry={loadModels} />
      </div>
    )
  }

  if (!models.length) {
    return (
      <div>
        <PageHeader eyebrow="Prediction studio" title="Make a prediction" description="Enter values manually or upload a file to get predictions from a trained model." />
        <Card>
          <EmptyState
            icon={BrainCircuit}
            title="No trained models available"
            description="Train your first model and it will appear here, ready to make single or batch predictions with explanations."
            action={<Link to="/train" className="btn-primary"><Zap className="h-4 w-4" /> Train a model first</Link>}
          />
        </Card>
      </div>
    )
  }

  const singleResult = result?.prediction
  const explanations = result?.explanations || []
  const comparison = result?.summary?.actual_comparison
  const batchSummary = batchResult?.summary || {}

  return (
    <div>
      <PageHeader
        eyebrow="Prediction studio"
        title="Make a prediction"
        description="Choose a trained model, enter values or upload a file, and get predictions with explanations and uncertainty."
        actions={<Link to="/history" className="btn-secondary"><HistoryIcon className="h-4 w-4" /> Prediction history</Link>}
      />

      {/* Model selector */}
      <Card className="mb-5 p-5">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-center">
          <div>
            <label htmlFor="predict-model" className="label">Prediction model</label>
            <select id="predict-model" className="input" value={modelId} onChange={(event) => setModelId(event.target.value)} disabled={predicting || batchLoading}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.is_best ? '★ ' : ''}{m.name} — {m.training_name} ({m.task_type}){m.load_error ? ' · file missing' : ''}</option>
              ))}
            </select>
          </div>
          {model ? (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 lg:justify-end">
              <div className="flex items-center gap-2"><Badge tone={isClass ? 'teal' : 'indigo'}>{isClass ? 'Classification' : 'Regression'}</Badge>{model.is_best ? <Badge tone="emerald">Best model</Badge> : null}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Target <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{model.target_column}</span></div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Test {isClass ? 'accuracy' : 'R²'} <span className="font-semibold text-slate-800 dark:text-slate-200">{isClass ? formatPercent(model.metrics?.accuracy, 1) : formatNumber(model.metrics?.r2, 3)}</span></div>
              <Link to={`/models/${model.training_id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Model details <ArrowRight className="h-3.5 w-3.5" /></Link>
            </div>
          ) : null}
        </div>
        {model?.load_error ? <Callout tone="rose" className="mt-4" title="Model file missing">{model.load_error} Open the training run and train again.</Callout> : null}
      </Card>

      <Tabs
        className="mb-5"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'single', label: 'Single prediction', icon: Target },
          { id: 'batch', label: 'Batch upload', icon: Upload },
        ]}
      />

      {/* ---------------- SINGLE ---------------- */}
      {tab === 'single' ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.25fr)]">
          <Card className="p-5 sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div><h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Enter input values</h2><p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Typical values are filled in for speed. Replace them with your own data.</p></div>
              <button type="button" onClick={useTypical} className="flex-shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-600 transition hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10">Use typical</button>
            </div>
            {!features.length ? (
              <Callout tone="rose">This model has no saved feature information. Train it again.</Callout>
            ) : (
              <form onSubmit={predictSingle} className="space-y-4">
                {features.map((feature) => (
                  <div key={feature.name}>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label htmlFor={`feature-${feature.name}`} className="label mb-0 font-mono text-[13px]">{feature.name}</label>
                      <Badge tone={feature.kind === 'numeric' ? 'indigo' : 'teal'} className="!px-1.5 !py-0.5 !text-[9px]">{feature.kind}</Badge>
                    </div>
                    {feature.kind === 'numeric' ? (
                      <>
                        <input id={`feature-${feature.name}`} type="number" step="any" inputMode="decimal" className="input" placeholder={`e.g. ${fmtValue(feature.typical)}`} value={values[feature.name] ?? ''} onChange={(event) => setField(feature.name, event.target.value)} />
                        <p className="hint">Training range: {fmtValue(feature.min)} to {fmtValue(feature.max)} · typical {fmtValue(feature.typical)}</p>
                      </>
                    ) : feature.categories?.length && feature.categories.length <= 20 ? (
                      <>
                        <select id={`feature-${feature.name}`} className="input" value={values[feature.name] ?? ''} onChange={(event) => setField(feature.name, event.target.value)}>
                          {!(feature.categories || []).includes(String(values[feature.name] ?? '')) ? <option value={values[feature.name] ?? ''}>{values[feature.name] || 'Select a value…'}</option> : null}
                          {feature.categories.map((category) => <option key={category} value={category}>{category}</option>)}
                        </select>
                        <p className="hint">Most common value in training: {String(feature.typical)}</p>
                      </>
                    ) : (
                      <>
                        <input id={`feature-${feature.name}`} list={`list-${feature.name}`} className="input" placeholder={`e.g. ${feature.typical}`} value={values[feature.name] ?? ''} onChange={(event) => setField(feature.name, event.target.value)} />
                        <datalist id={`list-${feature.name}`}>{(feature.categories || []).map((category) => <option key={category} value={category} />)}</datalist>
                        <p className="hint">Seen in training: {(feature.categories || []).slice(0, 4).join(', ')}{feature.categories?.length > 4 ? '…' : ''}. Unseen values are ignored by the encoder.</p>
                      </>
                    )}
                  </div>
                ))}
                {formError ? <Callout tone="rose" title="Check your inputs">{formError}</Callout> : null}
                <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
                  <Button type="submit" icon={Zap} loading={predicting} disabled={Boolean(model?.load_error)} className="flex-1 py-3">{predicting ? 'Generating prediction…' : 'Generate prediction'}</Button>
                  <Button variant="secondary" icon={Wand2} onClick={useTypical} disabled={predicting}>Reset</Button>
                </div>
                <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500"><Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> Predictions depend on patterns in historical data. Values far outside the training range make results less reliable.</p>
              </form>
            )}
          </Card>

          <div className="min-w-0 space-y-5" ref={resultRef}>
            {!result ? (
              <Card className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
                <div className="relative mb-5">
                  <div className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-teal-500 text-white shadow-lift"><Zap className="h-7 w-7" /></div>
                  <span className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-amber-400 text-white dark:border-slate-900"><Lightbulb className="h-3 w-3" /></span>
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">Your prediction will appear here</h2>
                <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-500 dark:text-slate-400">Fill in the input values and select <strong>Generate prediction</strong>. You will see the result, uncertainty or confidence, and which features influenced it.</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <Badge tone="indigo">{features.length} inputs</Badge>
                  <Badge tone="teal">{isClass ? 'Class probabilities' : '95% prediction interval'}</Badge>
                  <Badge tone="violet">Feature explanations</Badge>
                </div>
              </Card>
            ) : (
              <>
                <Card className="overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
                    <div className="flex items-center gap-2"><Badge tone={isClass ? 'teal' : 'indigo'}>{isClass ? 'Classification result' : 'Regression result'}</Badge><span className="text-xs text-slate-500 dark:text-slate-400">{model?.name}</span></div>
                    <span className="text-[11px] text-slate-400">{formatDate(result.created_at, true)}</span>
                  </div>
                  <div className="p-5 sm:p-6">
                    {!isClass ? (
                      <>
                        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">Predicted {model?.target_column}</p>
                        <p className="mt-1.5 break-words font-display text-[40px] font-extrabold leading-none tracking-tight text-slate-900 dark:text-white sm:text-[46px]">{fmtValue(singleResult.value)}</p>
                        {singleResult.interval_lower !== null && singleResult.interval_lower !== undefined ? (
                          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Approx. {singleResult.interval_pct || 95}% prediction interval</p>
                              <Badge tone="violet">± {fmtValue((singleResult.interval_upper - singleResult.interval_lower) / 2)}</Badge>
                            </div>
                            <p className="mt-2 font-display text-lg font-bold text-slate-800 dark:text-slate-100">{fmtValue(singleResult.interval_lower)} <span className="mx-1 text-sm font-normal text-slate-400">to</span> {fmtValue(singleResult.interval_upper)}</p>
                            <div className="relative mt-3 h-2 rounded-full bg-gradient-to-r from-brand-200 via-brand-400 to-teal-300 dark:from-brand-500/30 dark:via-brand-500/60 dark:to-teal-500/40">
                              <span className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand-600 shadow dark:border-slate-900" />
                            </div>
                            <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">The interval comes from the spread of errors on held-out test data. It assumes new records resemble the test data and is not a hard guarantee.</p>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">Predicted {model?.target_column}</p>
                        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
                          <p className="break-words font-display text-[36px] font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-[42px]">{singleResult.label}</p>
                          <div className="rounded-xl bg-teal-50 px-4 py-2.5 text-right dark:bg-teal-500/10">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">Confidence</p>
                            <p className="font-display text-2xl font-extrabold text-teal-700 dark:text-teal-200">{formatPercent(singleResult.confidence, 1)}</p>
                          </div>
                        </div>
                        {singleResult.probabilities?.length ? (
                          <div className="mt-5 space-y-2.5">
                            {singleResult.probabilities.map((item) => {
                              const isTop = String(item.label) === String(singleResult.label)
                              return (
                                <div key={item.label}>
                                  <div className="mb-1 flex items-center justify-between gap-3 text-xs"><span className={classNames('font-semibold', isTop ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400')}>{item.label} {isTop ? <span className="ml-1 text-[10px] font-bold uppercase tracking-wide text-teal-600 dark:text-teal-300">predicted</span> : null}</span><span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300">{formatPercent(item.probability, 1)}</span></div>
                                  <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className={classNames('h-full rounded-full', isTop ? 'bg-gradient-to-r from-brand-500 to-teal-400' : 'bg-slate-300 dark:bg-slate-600')} style={{ width: `${Math.max(1.5, (Number(item.probability) || 0) * 100)}%` }} /></div>
                                </div>
                              )
                            })}
                          </div>
                        ) : null}
                        <p className="mt-4 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">Confidence is the model's estimated probability for the predicted class. It is not a guarantee of correctness. Probabilities can be overconfident on small datasets.</p>
                      </>
                    )}

                    {result.summary?.warnings?.length ? (
                      <Callout tone="amber" className="mt-4" icon={AlertTriangle} title="Warnings about these inputs">
                        <ul className="space-y-1">{result.summary.warnings.map((warning, index) => <li key={index}>• {warning}</li>)}</ul>
                      </Callout>
                    ) : null}

                    {/* Actual comparison */}
                    <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                      {comparison ? (
                        <>
                          <p className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> Compared with the actual value</p>
                          {!isClass ? (
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                              {[
                                ['Actual', fmtValue(comparison.actual)],
                                ['Predicted', fmtValue(comparison.predicted)],
                                ['Error (pred − actual)', `${comparison.error > 0 ? '+' : ''}${fmtValue(comparison.error)}`],
                                ['Inside 95% interval', comparison.within_interval === null || comparison.within_interval === undefined ? '—' : comparison.within_interval ? 'Yes' : 'No'],
                              ].map(([label, value]) => (
                                <div key={label} className="rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{value}</p></div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-3 text-sm">
                              <Badge tone={comparison.correct ? 'emerald' : 'rose'}>{comparison.correct ? 'Correct prediction' : 'Incorrect prediction'}</Badge>
                              <span className="text-slate-500 dark:text-slate-400">Actual: <strong className="text-slate-900 dark:text-white">{comparison.actual}</strong></span>
                              <span className="text-slate-500 dark:text-slate-400">Predicted: <strong className="text-slate-900 dark:text-white">{comparison.predicted}</strong></span>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Have the actual outcome? Compare it</p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Add the real value. AIPulse stores it with this prediction and shows the error. This also improves your model drift and quality checks later.</p>
                          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                            {isClass ? (
                              singleResult.probabilities?.length ? (
                                <select className="input sm:max-w-[240px]" value={actualValue} onChange={(event) => setActualValue(event.target.value)} aria-label="Actual class">
                                  <option value="">Select actual class…</option>
                                  {singleResult.probabilities.map((item) => <option key={item.label} value={item.label}>{item.label}</option>)}
                                </select>
                              ) : (
                                <input className="input sm:max-w-[240px]" placeholder="Enter actual class" value={actualValue} onChange={(event) => setActualValue(event.target.value)} />
                              )
                            ) : (
                              <input type="number" step="any" className="input sm:max-w-[240px]" placeholder={`Actual ${model?.target_column}`} value={actualValue} onChange={(event) => setActualValue(event.target.value)} />
                            )}
                            <Button variant="secondary" icon={Target} loading={actualBusy} onClick={addActual}>Compare with actual</Button>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="mt-5 flex flex-wrap items-center gap-2.5">
                      <Button variant="secondary" icon={FileText} loading={reportBusy === 'pdf'} disabled={Boolean(reportBusy)} onClick={() => makePredictionReport(result.id, 'pdf')}>Download PDF</Button>
                      <Button variant="secondary" icon={FileSpreadsheet} loading={reportBusy === 'excel'} disabled={Boolean(reportBusy)} onClick={() => makePredictionReport(result.id, 'excel')}>Download Excel</Button>
                      <Button variant="ghost" icon={Wand2} onClick={() => { setResult(null); setActualValue(''); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>New prediction</Button>
                    </div>
                  </div>
                </Card>

                {explanations.length ? (
                  <>
                    <ChartCard
                      title="Why the model gave this result"
                      subtitle={isClass ? 'How each input changed the probability of the predicted class, compared with a typical training value.' : 'How each input pushed the prediction up or down, compared with a typical training value.'}
                      chartRef={explanationRef}
                      filename="prediction-explanation.png"
                    >
                      <ChartCanvas type="bar" data={singleChart} options={singleChartOptions} chartRef={explanationRef} height="h-64" />
                      <p className="mt-3 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">Method: model-agnostic local perturbation (LIME-style). Each feature is replaced by a typical training value (median or most frequent), one at a time, and the prediction is recalculated. Contributions are approximate because features can interact.</p>
                    </ChartCard>

                    <Card className="p-5">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div><h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">What influenced this prediction</h3><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">In plain words, from the strongest factor to the weakest.</p></div>
                        <Badge tone="violet">{explanations.length} factors</Badge>
                      </div>
                      <div className="space-y-2.5">
                        {(showAllFactors ? explanations : explanations.slice(0, 5)).map((item) => (
                          <div key={item.feature} className="flex items-start gap-3 rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                            <div className={classNames('grid h-8 w-8 flex-shrink-0 place-items-center rounded-lg', item.direction === 'increases' ? 'bg-teal-50 dark:bg-teal-500/10' : item.direction === 'decreases' ? 'bg-rose-50 dark:bg-rose-500/10' : 'bg-slate-100 dark:bg-slate-800')}><FactorIcon direction={item.direction} /></div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">{item.feature}</p>
                                <Badge tone={item.direction === 'increases' ? 'teal' : item.direction === 'decreases' ? 'rose' : 'slate'}>{item.impact_pct}% of impact</Badge>
                              </div>
                              <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{item.text}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                      {explanations.length > 5 ? (
                        <button type="button" onClick={() => setShowAllFactors((value) => !value)} className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">
                          {showAllFactors ? <>Show fewer factors <ChevronUp className="h-3.5 w-3.5" /></> : <>Show all {explanations.length} factors <ChevronDown className="h-3.5 w-3.5" /></>}
                        </button>
                      ) : null}
                    </Card>
                  </>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* ---------------- BATCH ---------------- */}
      {tab === 'batch' ? (
        <div className="space-y-5">
          <Card className="p-5 sm:p-6">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div>
                <div className="mb-4 flex items-start gap-3">
                  <div className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><Table2 className="h-5 w-5" /></div>
                  <div><h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Upload new data for bulk predictions</h2><p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">Upload a CSV, XLSX or JSON file with the same feature columns as the training data. Up to 2,000 rows per file.</p></div>
                </div>
                <div
                  className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-8 text-center transition ${dragOver ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/10' : 'border-slate-200 bg-slate-50/60 hover:border-brand-300 dark:border-slate-700 dark:bg-slate-950/40'}`}
                  onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(event) => { event.preventDefault(); setDragOver(false); chooseBatchFile(event.dataTransfer.files?.[0]) }}
                >
                  <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-white text-brand-600 shadow-sm dark:bg-slate-800 dark:text-brand-300"><CloudUpload className="h-5 w-5" /></div>
                  {batchFile ? (
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{batchFile.name}</p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{(batchFile.size / 1024).toFixed(1)} KB · ready to predict</p>
                      <button type="button" onClick={() => { setBatchFile(null); if (batchInputRef.current) batchInputRef.current.value = '' }} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-300"><X className="h-3.5 w-3.5" /> Remove file</button>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Drag and drop your batch file here</p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">or choose it from your computer</p>
                      <button type="button" onClick={() => batchInputRef.current?.click()} className="btn-secondary btn-sm mt-3">Browse files</button>
                    </>
                  )}
                  <input ref={batchInputRef} type="file" accept=".csv,.xlsx,.json" className="hidden" onChange={(event) => chooseBatchFile(event.target.files?.[0])} />
                </div>
                {batchError ? <Callout tone="rose" className="mt-4" title="Batch prediction problem">{batchError}</Callout> : null}
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <Button icon={Zap} loading={batchLoading} disabled={!batchFile || Boolean(model?.load_error)} onClick={runBatch}>{batchLoading ? 'Predicting rows…' : 'Run batch prediction'}</Button>
                  {batchResult ? <Button variant="secondary" icon={HistoryIcon} onClick={() => { setBatchResult(null); setBatchFile(null); if (batchInputRef.current) batchInputRef.current.value = '' }}>Predict another file</Button> : null}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Required columns</p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Your file must contain every feature below. Extra columns are ignored.</p>
                <div className="mt-3 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                  {batchFeatureNames.map((name) => <span key={name} className="rounded-lg bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700">{name}</span>)}
                </div>
                <div className="mt-4 border-t border-dashed border-slate-200 pt-3 dark:border-slate-700">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Optional actual column</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Include a column named <code className="rounded bg-slate-200/70 px-1 dark:bg-slate-800">{model?.target_column}</code> or <code className="rounded bg-slate-200/70 px-1 dark:bg-slate-800">actual</code> to compare predictions with real outcomes automatically.</p>
                </div>
              </div>
            </div>
          </Card>

          {batchResult ? (
            <div ref={batchRef} className="scroll-mt-24 space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Card className="p-5"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Rows predicted</p><p className="mt-2 font-display text-[26px] font-extrabold leading-none text-slate-900 dark:text-white">{formatNumber(batchSummary.count ?? batchRows.length, 0)}</p><p className="mt-2 text-xs text-slate-400">Model: {batchResult.model_name}</p></Card>
                {!isClass ? (
                  <>
                    <Card className="p-5"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Average prediction</p><p className="mt-2 font-display text-[26px] font-extrabold leading-none text-slate-900 dark:text-white">{fmtValue(batchSummary.average_prediction)}</p><p className="mt-2 text-xs text-slate-400">Across all rows</p></Card>
                    <Card className="p-5"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Range</p><p className="mt-2 font-display text-[22px] font-extrabold leading-tight text-slate-900 dark:text-white">{fmtValue(batchSummary.minimum_prediction)} <span className="text-sm font-normal text-slate-400">to</span> {fmtValue(batchSummary.maximum_prediction)}</p><p className="mt-2 text-xs text-slate-400">Minimum to maximum</p></Card>
                  </>
                ) : (
                  <>
                    <Card className="p-5"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Most predicted class</p><p className="mt-2 truncate font-display text-[24px] font-extrabold leading-none text-slate-900 dark:text-white">{Object.entries(batchSummary.class_counts || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'}</p><p className="mt-2 text-xs text-slate-400">{Object.entries(batchSummary.class_counts || {}).sort((a, b) => b[1] - a[1])[0]?.[1] ?? 0} of {batchSummary.count ?? batchRows.length} rows</p></Card>
                    <Card className="p-5"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Average confidence</p><p className="mt-2 font-display text-[26px] font-extrabold leading-none text-slate-900 dark:text-white">{batchSummary.average_confidence !== null && batchSummary.average_confidence !== undefined ? formatPercent(batchSummary.average_confidence, 1) : '—'}</p><p className="mt-2 text-xs text-slate-400">Mean top-class probability</p></Card>
                  </>
                )}
                <Card className="p-5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{batchSummary.actual_comparison ? (isClass ? 'Accuracy vs actual' : 'R² vs actual') : 'Model test score'}</p>
                  <p className="mt-2 font-display text-[26px] font-extrabold leading-none text-slate-900 dark:text-white">{batchSummary.actual_comparison ? (isClass ? formatPercent(batchSummary.actual_comparison.accuracy, 1) : formatNumber(batchSummary.actual_comparison.r2, 3)) : (isClass ? formatPercent(model?.metrics?.accuracy, 1) : formatNumber(model?.metrics?.r2, 3))}</p>
                  <p className="mt-2 text-xs text-slate-400">{batchSummary.actual_comparison ? `Compared on ${batchSummary.actual_comparison.count} rows` : 'Held-out test score of this model'}</p>
                </Card>
              </div>

              {batchSummary.warnings?.length ? <Callout tone="amber" icon={AlertTriangle} title="Data warnings"><ul className="space-y-1">{batchSummary.warnings.map((warning, index) => <li key={index}>• {warning}</li>)}</ul></Callout> : null}

              {batchSummary.actual_comparison ? (
                <Callout tone="emerald" icon={CheckCircle2} title="Comparison with actual values">
                  {!isClass ? (
                    <>Compared on <strong>{batchSummary.actual_comparison.count}</strong> rows: MAE <strong>{formatNumber(batchSummary.actual_comparison.mae, 4)}</strong> · RMSE <strong>{formatNumber(batchSummary.actual_comparison.rmse, 4)}</strong> · R² <strong>{formatNumber(batchSummary.actual_comparison.r2, 4)}</strong>.</>
                  ) : (
                    <><strong>{batchSummary.actual_comparison.correct}</strong> of <strong>{batchSummary.actual_comparison.count}</strong> rows were correct (accuracy <strong>{formatPercent(batchSummary.actual_comparison.accuracy, 1)}</strong>).</>
                  )}
                  {' '}Real-world results often differ from the held-out test score, especially on small or shifted samples.
                </Callout>
              ) : null}

              <Card className="overflow-hidden">
                <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                  <div><h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Prediction results</h3><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{filteredBatchRows.length} of {batchRows.length} rows shown. The Excel export contains every row with all inputs.</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <input className="input w-full py-1.5 text-xs sm:w-48" placeholder="Filter rows…" value={tableQuery} onChange={(event) => { setTableQuery(event.target.value); setTableVisible(25) }} aria-label="Filter batch prediction rows" />
                    </div>
                    <Button variant="secondary" size="sm" icon={Download} onClick={() => downloadBlob(buildBatchCsv(batchRows, batchFeatureNames), 'batch_predictions.csv', 'text/csv;charset=utf-8')}>CSV</Button>
                    <Button variant="secondary" size="sm" icon={FileSpreadsheet} loading={reportBusy === 'excel'} disabled={Boolean(reportBusy)} onClick={() => makePredictionReport(batchResult.id, 'excel')}>Excel</Button>
                    <Button variant="secondary" size="sm" icon={FileText} loading={reportBusy === 'pdf'} disabled={Boolean(reportBusy)} onClick={() => makePredictionReport(batchResult.id, 'pdf')}>PDF</Button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-max text-left">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800">
                        <th className="th">#</th>
                        {batchFeatureNames.slice(0, 6).map((name) => <th key={name} className="th font-mono">{name}</th>)}
                        {batchFeatureNames.length > 6 ? <th className="th">+{batchFeatureNames.length - 6} more</th> : null}
                        <th className="th">{isClass ? 'Predicted class' : 'Predicted value'}</th>
                        <th className="th">{isClass ? 'Confidence' : '95% interval'}</th>
                        <th className="th">Actual</th>
                        <th className="th">{isClass ? 'Status' : 'Error'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {filteredBatchRows.slice(0, tableVisible).map((row) => (
                        <tr key={row.row} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="td text-xs text-slate-400">{row.row}</td>
                          {batchFeatureNames.slice(0, 6).map((name) => <td key={name} className="td whitespace-nowrap text-xs">{typeof row.inputs?.[name] === 'number' ? fmtValue(row.inputs[name]) : String(row.inputs?.[name] ?? '—')}</td>)}
                          {batchFeatureNames.length > 6 ? <td className="td text-xs text-slate-400">…</td> : null}
                          <td className="td font-semibold text-slate-900 dark:text-white">{isClass ? String(row.label) : fmtValue(row.value)}</td>
                          <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{isClass ? formatPercent(row.confidence, 1) : row.interval_lower !== null && row.interval_lower !== undefined ? `${fmtValue(row.interval_lower)} – ${fmtValue(row.interval_upper)}` : '—'}</td>
                          <td className="td text-xs text-slate-500 dark:text-slate-400">{row.actual === undefined || row.actual === null ? '—' : isClass ? String(row.actual) : fmtValue(row.actual)}</td>
                          <td className="td text-xs">{isClass ? (row.correct === undefined ? '—' : row.correct ? <Badge tone="emerald">Correct</Badge> : <Badge tone="rose">Incorrect</Badge>) : (row.error === undefined || row.error === null ? '—' : <span className={row.error >= 0 ? 'text-amber-600 dark:text-amber-400' : 'text-brand-600 dark:text-brand-300'}>{row.error > 0 ? '+' : ''}{fmtValue(row.error)}</span>)}</td>
                        </tr>
                      ))}
                      {!filteredBatchRows.length ? <tr><td colSpan={batchFeatureNames.slice(0, 6).length + 6} className="px-4 py-10 text-center text-sm text-slate-400">No rows match “{tableQuery}”.</td></tr> : null}
                    </tbody>
                  </table>
                </div>
                {filteredBatchRows.length > tableVisible ? (
                  <div className="border-t border-slate-100 p-4 text-center dark:border-slate-800"><Button variant="secondary" size="sm" onClick={() => setTableVisible((value) => value + 25)}>Show more rows ({Math.min(filteredBatchRows.length - tableVisible, 25)} of {filteredBatchRows.length - tableVisible})</Button></div>
                ) : null}
              </Card>
            </div>
          ) : (
            <Card className="p-5">
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div><h3 className="font-display text-base font-bold text-slate-900 dark:text-white">How batch predictions work</h3><p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">AIPulse checks the required feature columns, fills missing values the same way as training, runs the selected model on every row, and reports warnings, summary statistics and a comparison when actual outcomes are present. Every batch is saved to your prediction history.</p></div>
                <div className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-2xl bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-300"><BarChart3 className="h-5 w-5" /></div>
              </div>
            </Card>
          )}
        </div>
      ) : null}
    </div>
  )
}
