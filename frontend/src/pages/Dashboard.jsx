import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BrainCircuit,
  Clock3,
  Database,
  FileText,
  History,
  Plus,
  Rocket,
  Sparkles,
  Target,
  TrendingUp,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react'
import {
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js'
import { ChartCanvas, ChartCard, ChartEmpty } from '../components/charts.jsx'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, ProgressBar, ScoreBar, StatCard } from '../components/ui.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useTheme } from '../context/ThemeContext.jsx'
import { api, errorMessage } from '../lib/api.js'
import { baseOptions, PALETTE, chartColors } from '../lib/charts.js'
import { formatDate, formatNumber, formatPercent, predictionDisplay, timeAgo } from '../lib/format.js'

function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

const TASK_LABELS = { regression: 'Regression', classification: 'Classification' }

export default function Dashboard() {
  const { user } = useAuth()
  const { isDark } = useTheme()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const trendRef = useRef(null)
  const splitRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await api.get('/api/dashboard'))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const colors = chartColors(isDark)

  const trendChart = useMemo(() => {
    const points = data?.prediction_trend || []
    return {
      labels: points.map((p) => new Date(`${p.date}T00:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: 'short' })),
      datasets: [
        {
          label: 'Predictions',
          data: points.map((p) => p.count),
          borderColor: PALETTE.indigo,
          borderWidth: 2.5,
          tension: 0.38,
          fill: true,
          backgroundColor: (ctx) => {
            const { ctx: canvas, chartArea } = ctx.chart
            if (!chartArea) return PALETTE.lightIndigo
            const gradient = canvas.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
            gradient.addColorStop(0, 'rgba(99, 102, 241, 0.28)')
            gradient.addColorStop(1, 'rgba(99, 102, 241, 0)')
            return gradient
          },
          pointRadius: 2.5,
          pointHoverRadius: 5,
          pointBackgroundColor: isDark ? '#0f172a' : '#ffffff',
          pointBorderColor: PALETTE.indigo,
          pointBorderWidth: 2,
        },
      ],
    }
  }, [data, isDark])

  const trendOptions = useMemo(() => {
    const options = baseOptions(isDark, { legend: false })
    options.scales.y.beginAtZero = true
    options.scales.y.ticks.precision = 0
    options.plugins.tooltip.callbacks = { label: (ctx) => ` ${ctx.parsed.y} prediction${ctx.parsed.y === 1 ? '' : 's'}` }
    return options
  }, [isDark])

  const splitChart = useMemo(() => {
    const split = data?.task_split || { regression: 0, classification: 0 }
    return {
      labels: ['Regression', 'Classification'],
      datasets: [
        {
          data: [split.regression, split.classification],
          backgroundColor: [PALETTE.indigo, PALETTE.teal],
          hoverBackgroundColor: [PALETTE.indigoDark, PALETTE.tealDark],
          borderWidth: 0,
          hoverOffset: 5,
        },
      ],
    }
  }, [data])

  const splitOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      cutout: '72%',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: colors.tooltipBg,
          titleColor: colors.tooltipText,
          bodyColor: '#e2e8f0',
          padding: 10,
          cornerRadius: 9,
          callbacks: { label: (ctx) => ` ${ctx.label}: ${ctx.parsed} run${ctx.parsed === 1 ? '' : 's'}` },
        },
      },
    }),
    [colors],
  )

  if (error && !data) {
    return (
      <div>
        <PageHeader title="Dashboard" description="Your prediction workspace at a glance." />
        <ErrorState message={error} onRetry={load} />
      </div>
    )
  }

  const stats = data?.stats || {}
  const trendTotal = (data?.prediction_trend || []).reduce((sum, point) => sum + point.count, 0)
  const onboarding = !loading && data && stats.total_datasets === 0 && stats.total_trainings === 0
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand-600 dark:text-brand-400">{today}</p>
          <h1 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-[30px]">
            {greeting()}, {user?.full_name?.split(' ')[0] || 'Analyst'} <span className="inline-block">👋</span>
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            Here is how your models and predictions are doing. Upload data, train new models, or run a prediction in seconds.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link to="/datasets?upload=1" className="btn-secondary">
            <Upload className="h-4 w-4" /> Upload dataset
          </Link>
          <Link to="/train" className="btn-primary">
            <Sparkles className="h-4 w-4" /> Train a model
          </Link>
        </div>
      </div>

      {onboarding ? (
        <Card className="relative overflow-hidden border-brand-200/70 bg-gradient-to-br from-brand-50 via-white to-teal-50/60 p-6 dark:border-brand-500/20 dark:from-brand-500/10 dark:via-slate-900 dark:to-teal-500/[0.06]">
          <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-brand-400/10 blur-2xl" />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <Badge tone="indigo" icon={Rocket}>Quick start</Badge>
              <h2 className="mt-3 font-display text-xl font-bold text-slate-900 dark:text-white">Get your first prediction in three steps</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                No dataset yet? Upload one of the sample CSV files in the <code className="rounded bg-white/70 px-1.5 py-0.5 text-xs dark:bg-slate-800">sample_data</code> folder, or paste your own rows.
              </p>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3 lg:w-[560px]">
              {[
                { to: '/datasets?upload=1', icon: Database, step: '01', title: 'Add data', text: 'Upload or enter rows' },
                { to: '/train', icon: BrainCircuit, step: '02', title: 'Train & compare', text: 'Tune models automatically' },
                { to: '/predict', icon: Zap, step: '03', title: 'Predict & explain', text: 'Get answers with reasons' },
              ].map((item) => (
                <Link key={item.step} to={item.to} className="group rounded-xl border border-white/80 bg-white/80 p-3.5 transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-700/70 dark:bg-slate-900/70">
                  <div className="flex items-center justify-between">
                    <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><item.icon className="h-4 w-4" /></div>
                    <span className="text-[10px] font-bold text-slate-300 dark:text-slate-600">{item.step}</span>
                  </div>
                  <p className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">{item.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{item.text}</p>
                </Link>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      {/* KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total predictions" value={formatNumber(stats.total_predictions || 0, 0)} hint={`${stats.batch_predictions || 0} batch · ${stats.single_predictions || 0} single`} icon={Activity} tone="indigo" to="/history" loading={loading} />
        <StatCard
          label="Best classification accuracy"
          value={stats.best_accuracy ? formatPercent(stats.best_accuracy.value) : '—'}
          hint={stats.best_accuracy ? stats.best_accuracy.model : 'Train a classifier to see this'}
          sub={stats.best_accuracy ? stats.best_accuracy.training_name : 'Held-out test score'}
          icon={Target}
          tone="teal"
          to={stats.best_accuracy ? `/models/${stats.best_accuracy.training_id}` : '/train'}
          loading={loading}
        />
        <StatCard
          label="Best regression R²"
          value={stats.best_r2 ? formatNumber(stats.best_r2.value, 3) : '—'}
          hint={stats.best_r2 ? stats.best_r2.model : 'Train a regressor to see this'}
          sub={stats.best_r2 ? stats.best_r2.training_name : '1.0 is a perfect fit'}
          icon={TrendingUp}
          tone="violet"
          to={stats.best_r2 ? `/models/${stats.best_r2.training_id}` : '/train'}
          loading={loading}
        />
        <StatCard label="Models trained" value={formatNumber(stats.total_trainings || 0, 0)} hint={`${stats.total_models || 0} algorithms compared`} icon={BrainCircuit} tone="amber" to="/models" loading={loading} />
      </div>

      {/* Mini library strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-slate-200/70 bg-white/70 px-5 py-3.5 text-sm dark:border-slate-800 dark:bg-slate-900/60">
        <span className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200"><Database className="h-4 w-4 text-brand-500" /> {stats.total_datasets || 0} dataset{stats.total_datasets === 1 ? '' : 's'}</span>
        <span className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200"><FileText className="h-4 w-4 text-teal-500" /> {stats.total_reports || 0} report{stats.total_reports === 1 ? '' : 's'}</span>
        <span className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200"><Clock3 className="h-4 w-4 text-amber-500" /> {trendTotal} prediction{trendTotal === 1 ? '' : 's'} in the last 14 days</span>
        <Link to="/reports" className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">View reports <ArrowRight className="h-3.5 w-3.5" /></Link>
      </div>

      {/* Charts row */}
      <div className="grid gap-5 xl:grid-cols-3">
        <ChartCard title="Prediction activity" subtitle="Predictions generated per day over the last 14 days." className="xl:col-span-2" chartRef={trendRef} filename="prediction-activity.png">
          {loading ? <div className="h-64 skeleton" /> : trendTotal === 0 ? <ChartEmpty message="No predictions yet. Your activity will appear here after the first prediction." /> : <ChartCanvas type="line" data={trendChart} options={trendOptions} chartRef={trendRef} height="h-64" />}
        </ChartCard>
        <ChartCard title="Training mix" subtitle="Completed training runs by task type.">
          {loading ? (
            <div className="h-64 skeleton" />
          ) : (stats.total_trainings || 0) === 0 ? (
            <ChartEmpty message="Train a regression or classification model to see the split." />
          ) : (
            <div>
              <div className="relative mx-auto h-44 max-w-[220px]">
                <ChartCanvas type="doughnut" data={splitChart} options={splitOptions} chartRef={splitRef} height="h-44" />
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">{stats.total_trainings}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">runs</span>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                {[
                  { label: 'Regression', value: data?.task_split?.regression || 0, color: 'bg-brand-500' },
                  { label: 'Classification', value: data?.task_split?.classification || 0, color: 'bg-teal-500' },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400"><span className={`h-2 w-2 rounded-full ${item.color}`} /> {item.label}</div>
                    <p className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">{item.value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Performance + recent activity */}
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Model performance</h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Best model per training run, using its held-out test score.</p>
            </div>
            <Link to="/models" className="inline-flex flex-shrink-0 items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">All models <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
          {loading ? (
            <div className="space-y-3 p-5">{[1, 2, 3].map((i) => <div key={i} className="h-12 skeleton" />)}</div>
          ) : (data?.model_performance || []).length === 0 ? (
            <EmptyState icon={BrainCircuit} title="No trained models yet" description="Train a model on one of your datasets to compare algorithms and track performance here." action={<Link to="/train" className="btn-primary btn-sm"><Sparkles className="h-3.5 w-3.5" /> Train your first model</Link>} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800">
                    <th className="th">Model</th><th className="th">Task</th><th className="th">Test score</th><th className="th">CV mean</th><th className="th">Trained</th><th className="th" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {data.model_performance.slice(0, 5).map((item) => {
                    const pct = item.task_type === 'classification' ? (Number(item.score) || 0) * 100 : Math.max(0, Math.min(100, (Number(item.score) || 0) * 100))
                    return (
                      <tr key={item.training_id} className="group transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="td">
                          <Link to={`/models/${item.training_id}`} className="block">
                            <p className="font-semibold text-slate-900 group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-300">{item.model_name}</p>
                            <p className="mt-0.5 max-w-[240px] truncate text-xs text-slate-500 dark:text-slate-400">{item.training_name}</p>
                          </Link>
                        </td>
                        <td className="td"><Badge tone={item.task_type === 'regression' ? 'indigo' : 'teal'}>{TASK_LABELS[item.task_type]}</Badge></td>
                        <td className="td">
                          <div className="w-36">
                            <ScoreBar value={pct} color={item.task_type === 'regression' ? 'bg-violet-500' : 'bg-teal-500'} label={item.task_type === 'regression' ? formatNumber(item.score, 3) : formatPercent(item.score)} />
                          </div>
                        </td>
                        <td className="td tabular-nums">{formatNumber(item.cv_mean, 3)}</td>
                        <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(item.created_at)}</td>
                        <td className="td text-right"><Link to={`/models/${item.training_id}`} className="inline-flex rounded-lg p-1.5 text-slate-400 transition hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-500/10 dark:hover:text-brand-300" aria-label="Open model"><ArrowUpRight className="h-4 w-4" /></Link></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Recent activity</h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Latest actions in your workspace.</p>
            </div>
            <History className="h-4 w-4 text-slate-300 dark:text-slate-600" />
          </div>
          {loading ? (
            <div className="space-y-3 p-5">{[1, 2, 3, 4].map((i) => <div key={i} className="h-9 skeleton" />)}</div>
          ) : (data?.recent_activities || []).length === 0 ? (
            <EmptyState icon={Clock3} title="Nothing here yet" description="Your uploads, training runs, predictions and reports will appear here." />
          ) : (
            <ul className="space-y-0.5 p-2.5">
              {data.recent_activities.map((item) => (
                <li key={item.id} className="flex gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <span className="mt-1.5 flex h-2 w-2 flex-shrink-0 rounded-full bg-brand-400 ring-4 ring-brand-100 dark:ring-brand-500/10" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{item.action}</p>
                      <span className="flex-shrink-0 text-[10px] font-medium text-slate-400">{timeAgo(item.created_at)}</span>
                    </div>
                    {item.detail ? <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{item.detail}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Recent predictions */}
      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Recent predictions</h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Your latest single and batch results.</p>
          </div>
          <Link to="/history" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Full history <ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
        {loading ? (
          <div className="space-y-3 p-5">{[1, 2, 3].map((i) => <div key={i} className="h-11 skeleton" />)}</div>
        ) : (data?.recent_predictions || []).length === 0 ? (
          <EmptyState icon={Zap} title="No predictions yet" description="Open the Predict page, choose a trained model and enter values to get your first result." action={<Link to="/predict" className="btn-primary btn-sm"><Zap className="h-3.5 w-3.5" /> Make a prediction</Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800">
                  <th className="th">Date</th><th className="th">Model</th><th className="th">Mode</th><th className="th">Target</th><th className="th">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {data.recent_predictions.map((item) => (
                  <tr key={item.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(item.created_at, true)}</td>
                    <td className="td"><p className="font-semibold text-slate-800 dark:text-slate-100">{item.model_name}</p><p className="mt-0.5 max-w-[220px] truncate text-xs text-slate-500 dark:text-slate-400">{item.training_name}</p></td>
                    <td className="td"><Badge tone={item.mode === 'batch' ? 'violet' : 'sky'}>{item.mode === 'batch' ? 'Batch' : 'Single'}</Badge></td>
                    <td className="td font-mono text-xs">{item.target_column}</td>
                    <td className="td font-semibold text-slate-900 dark:text-white">{predictionDisplay(item.prediction)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
