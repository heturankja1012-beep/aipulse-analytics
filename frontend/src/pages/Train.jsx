import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BrainCircuit,
  Check,
  CheckCircle2,
  Clock3,
  Database,
  FlaskConical,
  Layers,
  ListChecks,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  Wand2,
} from 'lucide-react'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, PageHeader, PageLoader, Spinner, Toggle } from '../components/ui.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, errorMessage } from '../lib/api.js'
import { classNames, formatNumber, truncate } from '../lib/format.js'

const REGRESSION_MODELS = [
  { key: 'linear', name: 'Linear Regression', note: 'Simple baseline' },
  { key: 'decision_tree', name: 'Decision Tree', note: 'Easy to read' },
  { key: 'random_forest', name: 'Random Forest', note: 'Strong general choice' },
  { key: 'gradient_boosting', name: 'Gradient Boosting', note: 'Often very accurate' },
  { key: 'svm', name: 'Support Vector Machine', note: 'Good for smaller data' },
  { key: 'knn', name: 'K-Nearest Neighbors', note: 'Uses similar records' },
  { key: 'neural_network', name: 'Neural Network (MLP)', note: 'Captures complex patterns' },
  { key: 'xgboost', name: 'XGBoost', note: 'Optional package' },
]

const CLASSIFICATION_MODELS = [
  { key: 'logistic', name: 'Logistic Regression', note: 'Simple baseline' },
  { key: 'decision_tree', name: 'Decision Tree', note: 'Easy to read' },
  { key: 'random_forest', name: 'Random Forest', note: 'Strong general choice' },
  { key: 'gradient_boosting', name: 'Gradient Boosting', note: 'Often very accurate' },
  { key: 'svm', name: 'Support Vector Machine', note: 'Good for smaller data' },
  { key: 'knn', name: 'K-Nearest Neighbors', note: 'Uses similar records' },
  { key: 'neural_network', name: 'Neural Network (MLP)', note: 'Captures complex patterns' },
  { key: 'xgboost', name: 'XGBoost', note: 'Optional package' },
]

const STAGES = [
  'Checking and cleaning the dataset',
  'Preparing features inside leak-safe pipelines',
  'Training models and tuning hyperparameters',
  'Running cross-validation on the training split',
  'Scoring the best model on the held-out test set',
  'Computing feature importance and explanations',
]

function taskTone(task) {
  return task === 'regression' ? 'indigo' : task === 'classification' ? 'teal' : 'slate'
}

export default function Train() {
  const navigate = useNavigate()
  const toast = useToast()
  const [searchParams] = useSearchParams()
  const preselect = searchParams.get('dataset')

  const [datasets, setDatasets] = useState([])
  const [datasetsLoading, setDatasetsLoading] = useState(true)
  const [datasetsError, setDatasetsError] = useState('')
  const [health, setHealth] = useState({ xgboost: false })
  const [datasetId, setDatasetId] = useState(preselect || '')
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [form, setForm] = useState({
    name: '',
    target: '',
    taskType: 'auto',
    selectedFeatures: [],
    timeColumn: '',
    modelMode: 'auto',
    selectedModels: [],
    tune: true,
  })
  const [error, setError] = useState('')
  const [training, setTraining] = useState(false)
  const [stage, setStage] = useState(0)
  const [elapsed, setElapsed] = useState(0)

  const loadDatasets = useCallback(async () => {
    setDatasetsLoading(true)
    setDatasetsError('')
    try {
      const [data, healthData] = await Promise.all([
        api.get('/api/datasets'),
        api.get('/api/health').catch(() => ({ features: { xgboost: false } })),
      ])
      setDatasets(data.items || [])
      setHealth(healthData?.features || { xgboost: false })
      setDatasetId((current) => current || preselect || data.items?.[0]?.id || '')
    } catch (err) {
      setDatasetsError(errorMessage(err))
    } finally {
      setDatasetsLoading(false)
    }
  }, [preselect])

  useEffect(() => {
    loadDatasets()
  }, [loadDatasets])

  useEffect(() => {
    if (!datasetId) {
      setDetail(null)
      return undefined
    }
    let active = true
    setDetailLoading(true)
    setDetail(null)
    setForm((current) => ({ ...current, name: '', target: '', taskType: 'auto', selectedFeatures: [], timeColumn: '', selectedModels: [] }))
    setError('')
    api
      .get(`/api/datasets/${datasetId}`)
      .then((data) => {
        if (active) setDetail(data)
      })
      .catch((err) => {
        if (active) setError(errorMessage(err))
      })
      .finally(() => {
        if (active) setDetailLoading(false)
      })
    return () => {
      active = false
    }
  }, [datasetId])

  useEffect(() => {
    if (!training) return undefined
    setStage(0)
    setElapsed(0)
    const stageTimer = window.setInterval(() => setStage((s) => Math.min(STAGES.length - 1, s + 1)), 4200)
    const elapsedTimer = window.setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => {
      window.clearInterval(stageTimer)
      window.clearInterval(elapsedTimer)
    }
  }, [training])

  const columns = detail?.profile?.columns || []
  const targetInfo = columns.find((col) => col.name === form.target)

  const inferredTask = useMemo(() => {
    if (!targetInfo || !detail) return null
    const rows = detail.profile?.rows || detail.row_count || 0
    const unique = targetInfo.unique || 0
    if (targetInfo.kind === 'numeric') return unique > 10 ? 'regression' : 'classification'
    if (unique <= 1) return null
    if (unique <= 20 && unique <= Math.max(2, Math.floor(rows * 0.05))) return 'classification'
    return null
  }, [targetInfo, detail])

  const effectiveTask = form.taskType === 'auto' ? inferredTask : form.taskType
  const modelOptions = effectiveTask === 'classification' ? CLASSIFICATION_MODELS : REGRESSION_MODELS

  const availableColumns = useMemo(() => columns.filter((col) => col.name !== form.target && col.name !== form.timeColumn), [columns, form.target, form.timeColumn])

  const updateForm = (patch) => setForm((current) => ({ ...current, ...patch }))

  const selectTarget = (value) => {
    setError('')
    setForm((current) => ({
      ...current,
      target: value,
      selectedFeatures: current.selectedFeatures.filter((f) => f !== value),
      timeColumn: current.timeColumn === value ? '' : current.timeColumn,
    }))
  }

  const toggleFeature = (name) => {
    setForm((current) => ({
      ...current,
      selectedFeatures: current.selectedFeatures.includes(name) ? current.selectedFeatures.filter((f) => f !== name) : [...current.selectedFeatures, name],
    }))
  }

  const selectAllFeatures = () => updateForm({ selectedFeatures: availableColumns.map((col) => col.name) })
  const clearFeatures = () => updateForm({ selectedFeatures: [] })

  const toggleModel = (key) => {
    if (key === 'xgboost' && !health.xgboost) return
    setForm((current) => ({
      ...current,
      selectedModels: current.selectedModels.includes(key) ? current.selectedModels.filter((m) => m !== key) : [...current.selectedModels, key],
    }))
  }

  const setMode = (mode) => {
    setError('')
    updateForm({ modelMode: mode, selectedModels: mode === 'auto' ? [] : form.selectedModels })
  }

  const selectDataset = (id) => {
    setDatasetId(id)
    setError('')
  }

  const validate = () => {
    if (!datasetId || !detail) return 'Choose a dataset first.'
    if (!form.target) return 'Choose the target column you want to predict.'
    if (!effectiveTask) return 'The task could not be detected from this target. Choose Regression or Classification manually, or pick another target.'
    if (form.modelMode === 'manual' && form.selectedModels.length === 0) return 'Select at least one model, or switch back to automatic model selection.'
    if (columns.length < 2) return 'The dataset needs at least two columns.'
    return ''
  }

  const submit = async (event) => {
    event.preventDefault()
    const problem = validate()
    if (problem) {
      setError(problem)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    setError('')
    setTraining(true)
    try {
      const payload = {
        dataset_id: datasetId,
        name: form.name.trim() || undefined,
        target_column: form.target,
        feature_columns: form.selectedFeatures,
        task_type: form.taskType === 'auto' ? 'auto' : form.taskType,
        time_column: form.timeColumn || null,
        model_mode: form.modelMode,
        selected_models: form.modelMode === 'manual' ? form.selectedModels : [],
        tune: form.tune,
      }
      const run = await api.post('/api/trainings', payload)
      toast.success('Training complete', `${run.best_model_name} was selected. Test score: ${formatNumber(run.metrics_summary?.best_test_score, 4)}.`)
      navigate(`/models/${run.id}`)
    } catch (err) {
      setError(errorMessage(err))
      setTraining(false)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  if (datasetsLoading) return <PageLoader label="Loading your datasets…" />

  if (datasetsError) {
    return (
      <div>
        <PageHeader eyebrow="Machine learning" title="Train a model" />
        <ErrorState message={datasetsError} onRetry={loadDatasets} />
      </div>
    )
  }

  if (!datasets.length) {
    return (
      <div>
        <PageHeader eyebrow="Machine learning" title="Train a model" description="Compare several algorithms, tune them and pick the best one with cross-validation." />
        <Card>
          <EmptyState icon={Database} title="Add a dataset before training" description="Upload a CSV, XLSX or JSON file, or enter rows manually. Then come back here to train and compare models." action={<Link to="/datasets?upload=1" className="btn-primary"><Database className="h-4 w-4" /> Go to datasets</Link>} />
        </Card>
      </div>
    )
  }

  if (training) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card className="overflow-hidden">
          <div className="relative overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-slate-900 px-6 py-8 text-white sm:px-9">
            <div className="pointer-events-none absolute -right-16 -top-20 h-60 w-60 rounded-full bg-teal-400/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 -left-10 h-56 w-56 rounded-full bg-white/10 blur-3xl" />
            <div className="relative">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-brand-100">
                <Spinner size="sm" /> Training in progress
              </div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">Building and comparing your models</h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">
                <span className="font-semibold text-white">{detail?.name}</span> · predicting <span className="font-mono text-teal-200">{form.target}</span> · {form.modelMode === 'auto' ? 'automatic model selection' : `${form.selectedModels.length} selected model(s)`}
              </p>
            </div>
          </div>
          <div className="p-6 sm:p-9">
            <div className="mb-7 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><BrainCircuit className="h-5 w-5" /></div>
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{STAGES[stage]}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Step {stage + 1} of {STAGES.length}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Timer className="h-3.5 w-3.5" /> {elapsed}s</div>
            </div>
            <div className="mb-7 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-teal-400 transition-all duration-1000" style={{ width: `${Math.min(94, 14 + stage * 16)}%` }} />
            </div>
            <ol className="space-y-3">
              {STAGES.map((label, index) => {
                const done = index < stage
                const current = index === stage
                return (
                  <li key={label} className={classNames('flex items-center gap-3 rounded-xl border px-3.5 py-3 transition', current ? 'border-brand-200 bg-brand-50/60 dark:border-brand-500/25 dark:bg-brand-500/[0.07]' : 'border-transparent', done ? 'opacity-80' : !current ? 'opacity-45' : '')}>
                    <span className={classNames('grid h-6 w-6 flex-shrink-0 place-items-center rounded-full', done ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300' : current ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-400 dark:bg-slate-800')}>
                      {done ? <Check className="h-3.5 w-3.5" /> : current ? <Spinner size="sm" /> : <span className="text-[10px] font-bold">{index + 1}</span>}
                    </span>
                    <span className={classNames('text-sm', current ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400')}>{label}</span>
                  </li>
                )
              })}
            </ol>
            <Callout tone="indigo" className="mt-7" icon={ShieldCheck}>
              Hyperparameter tuning fits several candidates for each model with cross-validation, so this can take 20–90 seconds. The held-out test set is not used to tune or select the best model. Keep this tab open.
            </Callout>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        eyebrow="Machine learning"
        title="Train a model"
        description="Choose your data, target and features. AIPulse compares multiple algorithms, tunes them and explains which one is best."
        actions={<Link to="/models" className="btn-secondary"><BarChart3 className="h-4 w-4" /> Previous runs</Link>}
      />

      {error ? <Callout tone="rose" className="mb-5" title="Training could not start">{error}</Callout> : null}

      <form onSubmit={submit} className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {/* Step 1 */}
          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <span className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white shadow-sm">1</span>
              <div><h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Choose your dataset</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Training uses the cleaned version of the dataset if you cleaned it.</p></div>
            </div>
            <label htmlFor="train-dataset" className="label">Dataset</label>
            <select id="train-dataset" className="input" value={datasetId} onChange={(event) => selectDataset(event.target.value)} disabled={training}>
              {datasets.map((ds) => <option key={ds.id} value={ds.id}>{ds.name} · {formatNumber(ds.row_count, 0)} rows × {ds.column_count} cols</option>)}
            </select>
            {detailLoading ? (
              <div className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Spinner size="sm" /> Reading dataset profile…</div>
            ) : detail ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="indigo">{formatNumber(detail.row_count, 0)} rows</Badge>
                  <Badge tone="teal">{detail.column_count} columns</Badge>
                  <Badge tone={detail.quality_score >= 85 ? 'emerald' : detail.quality_score >= 70 ? 'teal' : 'amber'}>Quality {formatNumber(detail.quality_score, 0)} / 100</Badge>
                  {detail.is_cleaned ? <Badge tone="violet" icon={Wand2}>Cleaned data active</Badge> : null}
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {detail.description || 'No description added.'} {detail.is_cleaned ? 'The cleaning you applied on the dataset page will be used.' : 'Automatic cleaning will run before training.'}
                </p>
              </div>
            ) : null}
          </Card>

          {/* Step 2 */}
          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white shadow-sm">2</span>
                <div><h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Define the prediction</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Pick the column you want to predict and how the model should learn.</p></div>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="train-target" className="label">Target column <span className="text-rose-500">*</span></label>
                <select id="train-target" className="input" value={form.target} onChange={(event) => selectTarget(event.target.value)} disabled={!detail}>
                  <option value="">Select the column to predict…</option>
                  {columns.map((col) => <option key={col.name} value={col.name}>{col.name} · {col.kind} · {col.unique} unique</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="train-task" className="label">Task type</label>
                <select id="train-task" className="input" value={form.taskType} onChange={(event) => updateForm({ taskType: event.target.value, selectedModels: [] })}>
                  <option value="auto">Auto-detect {inferredTask ? `(currently ${inferredTask})` : ''}</option>
                  <option value="regression">Regression — predict a number</option>
                  <option value="classification">Classification — predict a class</option>
                </select>
              </div>
              <div>
                <label htmlFor="train-name" className="label">Run name <span className="font-normal text-slate-400">(optional)</span></label>
                <input id="train-name" className="input" placeholder={form.target ? `${detail?.name || 'Dataset'} · predict ${form.target}` : 'e.g. House price model v1'} maxLength={160} value={form.name} onChange={(event) => updateForm({ name: event.target.value })} />
              </div>
              <div>
                <label htmlFor="train-time" className="label">Time column for charts <span className="font-normal text-slate-400">(optional)</span></label>
                <select id="train-time" className="input" value={form.timeColumn} onChange={(event) => updateForm({ timeColumn: event.target.value, selectedFeatures: form.selectedFeatures.filter((f) => f !== event.target.value) })} disabled={!detail}>
                  <option value="">None</option>
                  {columns.filter((col) => col.name !== form.target).map((col) => <option key={col.name} value={col.name}>{col.name}{col.kind === 'datetime' ? ' · date/time' : ''}</option>)}
                </select>
              </div>
            </div>

            {targetInfo ? (
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5"><Target className="h-3.5 w-3.5 text-brand-500" /> <strong>{form.target}</strong></span>
                <span>Type: <strong className="capitalize">{targetInfo.kind}</strong></span>
                <span>Unique values: <strong>{targetInfo.unique}</strong></span>
                <span>Missing: <strong>{targetInfo.missing_pct}%</strong></span>
                {targetInfo.kind === 'numeric' ? <span>Range: <strong>{formatNumber(targetInfo.min, 2)} – {formatNumber(targetInfo.max, 2)}</strong></span> : null}
                <Badge tone={taskTone(effectiveTask)}>{effectiveTask ? `${effectiveTask} selected` : 'Task unclear'}</Badge>
              </div>
            ) : null}
            {form.target && !effectiveTask ? (
              <Callout tone="amber" className="mt-4" icon={AlertTriangle} title="This target looks unusual for a prediction task">
                It is text with many unique values (or only one value). For classification, use a column with a small number of categories. For regression, choose a numeric column. You can still override the task above, but training may fail.
              </Callout>
            ) : null}
            {targetInfo?.kind === 'numeric' && form.taskType === 'classification' ? (
              <Callout tone="amber" className="mt-4">Classification on a numeric target treats each distinct number as a class. This only makes sense for encoded classes such as 0 / 1.</Callout>
            ) : null}
          </Card>

          {/* Step 3 */}
          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <span className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white shadow-sm">3</span>
              <div><h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Select input features</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Leave all unchecked to let AIPulse choose. Checked columns are used exactly as selected.</p></div>
            </div>
            {!detail ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-slate-400 dark:border-slate-800">Choose a dataset to see its columns.</p>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={form.selectedFeatures.length ? 'indigo' : 'teal'}>{form.selectedFeatures.length ? `${form.selectedFeatures.length} selected manually` : 'Auto selection'}</Badge>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{availableColumns.length} columns available</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={selectAllFeatures} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-600 transition hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10">Select all</button>
                    <button type="button" onClick={clearFeatures} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">Use auto</button>
                  </div>
                </div>
                <div className="grid max-h-[290px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {availableColumns.map((col) => {
                    const checked = form.selectedFeatures.includes(col.name)
                    const risky = col.kind === 'categorical' && col.unique > 40
                    return (
                      <label key={col.name} className={classNames('flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition', checked ? 'border-brand-300 bg-brand-50/70 dark:border-brand-500/40 dark:bg-brand-500/10' : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700')}>
                        <input type="checkbox" checked={checked} onChange={() => toggleFeature(col.name)} className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-slate-300 text-brand-600 accent-brand-600" />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-mono text-[13px] font-semibold text-slate-800 dark:text-slate-100">{col.name}</span>
                            <Badge tone={col.kind === 'numeric' ? 'indigo' : 'teal'} className="!px-1.5 !py-0.5 !text-[9px]">{col.kind}</Badge>
                            {risky ? <Badge tone="amber" className="!px-1.5 !py-0.5 !text-[9px]">high cardinality</Badge> : null}
                          </span>
                          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                            {col.unique} unique · {col.missing_pct}% missing{col.kind === 'numeric' ? ` · ${formatNumber(col.min, 1)} to ${formatNumber(col.max, 1)}` : col.top_values?.[0] ? ` · top: ${truncate(col.top_values[0].value, 22)}` : ''}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                  {!availableColumns.length ? <p className="col-span-full rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-slate-400 dark:border-slate-800">No columns left. Clear the target or time column to see features.</p> : null}
                </div>
                <p className="hint">In auto mode, constant columns, ID-like columns and very high-cardinality text are skipped. Selecting an ID or row number as a feature usually creates a misleading model.</p>
              </>
            )}
          </Card>

          {/* Step 4 */}
          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <span className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white shadow-sm">4</span>
              <div><h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Models and tuning</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Use automatic selection or pick algorithms to compare yourself.</p></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => setMode('auto')} className={classNames('rounded-xl border p-4 text-left transition', form.modelMode === 'auto' ? 'border-brand-400 bg-brand-50/70 ring-2 ring-brand-500/15 dark:border-brand-500/50 dark:bg-brand-500/10' : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700')}>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><Sparkles className="h-4 w-4 text-brand-500" /> Automatic selection</span>
                  {form.modelMode === 'auto' ? <CheckCircle2 className="h-4 w-4 text-brand-600 dark:text-brand-300" /> : null}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Train every suitable model, tune it, then pick the best cross-validation score. Recommended.</p>
                <Badge tone="indigo" className="mt-2.5">Recommended</Badge>
              </button>
              <button type="button" onClick={() => setMode('manual')} className={classNames('rounded-xl border p-4 text-left transition', form.modelMode === 'manual' ? 'border-brand-400 bg-brand-50/70 ring-2 ring-brand-500/15 dark:border-brand-500/50 dark:bg-brand-500/10' : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700')}>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><ListChecks className="h-4 w-4 text-teal-500" /> Manual selection</span>
                  {form.modelMode === 'manual' ? <CheckCircle2 className="h-4 w-4 text-brand-600 dark:text-brand-300" /> : null}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Choose specific algorithms to compare. AIPulse still identifies the best one among them.</p>
              </button>
            </div>

            {form.modelMode === 'manual' ? (
              <div className="mt-4">
                {!effectiveTask ? (
                  <Callout tone="amber">Choose a target and task first to see the available models.</Callout>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {modelOptions.map((model) => {
                      const unavailable = model.key === 'xgboost' && !health.xgboost
                      const checked = form.selectedModels.includes(model.key)
                      return (
                        <button
                          key={model.key}
                          type="button"
                          disabled={unavailable}
                          onClick={() => toggleModel(model.key)}
                          className={classNames('flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition', unavailable ? 'cursor-not-allowed border-slate-200 opacity-50 dark:border-slate-800' : checked ? 'border-brand-300 bg-brand-50/70 dark:border-brand-500/40 dark:bg-brand-500/10' : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700')}
                        >
                          <span className={classNames('grid h-5 w-5 flex-shrink-0 place-items-center rounded-md border', checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900')}>{checked ? <Check className="h-3 w-3" /> : null}</span>
                          <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{model.name}</span><span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">{unavailable ? 'Not installed in this environment' : model.note}</span></span>
                        </button>
                      )
                    })}
                  </div>
                )}
                {form.selectedModels.length > 0 ? <p className="hint">{form.selectedModels.length} model{form.selectedModels.length === 1 ? '' : 's'} will be trained and compared.</p> : null}
              </div>
            ) : effectiveTask ? (
              <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Automatic mode will train: <span className="font-medium text-slate-700 dark:text-slate-300">{modelOptions.filter((m) => m.key !== 'xgboost' || health.xgboost).map((m) => m.name).join(', ')}</span> (on large datasets, slow models are skipped automatically).
              </p>
            ) : null}

            <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <Toggle checked={form.tune} onChange={(value) => updateForm({ tune: value })} label="Tune hyperparameters" description="Run a small randomized search (up to 4 candidates per model) with 3-fold cross-validation. Better scores, but slower. Turn off to use default settings." />
            </div>
          </Card>

          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400"><ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-teal-500" /> No data leakage: split first, then fit imputation, scaling, encoding and tuning on the training split only.</p>
            <Button type="submit" size="lg" icon={BrainCircuit} className="w-full flex-shrink-0 sm:w-auto">Train &amp; compare models</Button>
          </div>
        </div>

        {/* Sidebar */}
        <aside className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <Card className="p-5">
            <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Training summary</h3>
            <dl className="mt-4 space-y-3 text-sm">
              {[
                ['Dataset', detail?.name || '—'],
                ['Rows', detail ? formatNumber(detail.row_count, 0) : '—'],
                ['Target', form.target || 'Not selected'],
                ['Task', effectiveTask || 'Auto'],
                ['Features', form.selectedFeatures.length ? `${form.selectedFeatures.length} manual` : 'Auto'],
                ['Models', effectiveTask ? (form.modelMode === 'auto' ? 'All suitable' : `${form.selectedModels.length} selected`) : '—'],
                ['Tuning', form.tune ? 'On' : 'Off'],
                ['Time column', form.timeColumn || 'None'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-3 border-b border-dashed border-slate-100 pb-3 last:border-0 last:pb-0 dark:border-slate-800">
                  <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
                  <dd className="max-w-[60%] truncate text-right font-semibold text-slate-800 dark:text-slate-100" title={String(value)}>{value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card className="p-5">
            <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">How AIPulse keeps scores honest</h3>
            <ul className="mt-4 space-y-3.5">
              {[
                { icon: Layers, title: '80 / 20 split', text: 'Test data is held out before any preprocessing, tuning or model choice.' },
                { icon: FlaskConical, title: 'Cross-validation', text: 'K-fold CV on the training split selects the best model.' },
                { icon: ShieldCheck, title: 'Leak-safe pipelines', text: 'Imputers, scalers and encoders learn from training rows only.' },
                { icon: BarChart3, title: 'Full evaluation', text: 'You see test and train scores, CV results, confusion matrix and more.' },
              ].map((item) => (
                <li key={item.title} className="flex gap-3">
                  <div className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><item.icon className="h-4 w-4" /></div>
                  <div><p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{item.title}</p><p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{item.text}</p></div>
                </li>
              ))}
            </ul>
          </Card>

          <Callout tone="teal" icon={Clock3}>
            After training you can review charts, explain feature impact, run a drift check, generate PDF and Excel reports, and make predictions.
          </Callout>
        </aside>
      </form>
    </div>
  )
}
