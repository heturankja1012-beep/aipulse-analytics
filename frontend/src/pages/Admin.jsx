import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  BarChart3,
  BrainCircuit,
  Database,
  FileText,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserCheck,
  UserX,
  Users,
  Zap,
} from 'lucide-react'
import { Badge, Button, Card, ErrorState, Modal, PageHeader, StatCard, TableSkeleton } from '../components/ui.jsx'
import { ChartCanvas, ChartCard, ChartEmpty } from '../components/charts.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useTheme } from '../context/ThemeContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, buildQuery, errorMessage } from '../lib/api.js'
import { formatDate, timeAgo, titleCase, truncate } from '../lib/format.js'

const TABS = [
  { id: 'users', label: 'Users', icon: Users },
  { id: 'activity', label: 'Activity log', icon: Activity },
]

function actionTone(action = '') {
  const value = action.toLowerCase()
  if (value.includes('fail') || value.includes('error')) return 'rose'
  if (value.includes('delete') || value.includes('revoke')) return 'amber'
  if (value.includes('predict')) return 'teal'
  if (value.includes('train')) return 'indigo'
  if (value.includes('login') || value.includes('register')) return 'sky'
  return 'slate'
}

export default function Admin() {
  const { user: me } = useAuth()
  const { isDark } = useTheme()
  const toast = useToast()

  const [tab, setTab] = useState('users')
  const [stats, setStats] = useState(null)
  const [users, setUsers] = useState([])
  const [activities, setActivities] = useState([])
  const [activityTotal, setActivityTotal] = useState(0)
  const [activityQuery, setActivityQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activityLoading, setActivityLoading] = useState(false)
  const [userQuery, setUserQuery] = useState('')
  const [busyId, setBusyId] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const trendRef = useRef(null)
  const actionsRef = useRef(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [statsData, usersData, activityData] = await Promise.all([
        api.get('/api/admin/stats'),
        api.get('/api/admin/users'),
        api.get('/api/admin/activities' + buildQuery({ limit: 200 })),
      ])
      setStats(statsData)
      setUsers(usersData.items || [])
      setActivities(activityData.items || [])
      setActivityTotal(activityData.total ?? (activityData.items || []).length)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const searchActivities = useCallback(async (query) => {
    setActivityLoading(true)
    try {
      const data = await api.get('/api/admin/activities' + buildQuery({ q: query, limit: 200 }))
      setActivities(data.items || [])
      setActivityTotal(data.total ?? (data.items || []).length)
    } catch (err) {
      toast.error('Could not load activity log', errorMessage(err))
    } finally {
      setActivityLoading(false)
    }
  }, [toast])

  useEffect(() => {
    if (tab !== 'activity') return undefined
    const handle = window.setTimeout(() => searchActivities(activityQuery), 300)
    return () => window.clearTimeout(handle)
  }, [activityQuery, tab, searchActivities])

  const filteredUsers = useMemo(() => {
    const needle = userQuery.trim().toLowerCase()
    if (!needle) return users
    return users.filter((item) => `${item.full_name} ${item.email} ${item.role}`.toLowerCase().includes(needle))
  }, [users, userQuery])

  const updateUser = async (target, payload, successMessage) => {
    setBusyId(target.id)
    try {
      await api.patch(`/api/admin/users/${target.id}`, payload)
      toast.success('User updated', successMessage)
      await load()
    } catch (err) {
      toast.error('Could not update user', errorMessage(err))
    } finally {
      setBusyId('')
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    setBusyId(deleteTarget.id)
    try {
      await api.delete(`/api/admin/users/${deleteTarget.id}`)
      toast.success('User deleted', `${deleteTarget.email} and all related records were removed.`)
      setDeleteTarget(null)
      await load()
    } catch (err) {
      toast.error('Could not delete user', errorMessage(err))
    } finally {
      setDeleting(false)
      setBusyId('')
    }
  }

  const gridColor = isDark ? 'rgba(148,163,184,0.14)' : 'rgba(100,116,139,0.14)'
  const tickColor = isDark ? '#94a3b8' : '#64748b'
  const baseOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false }, ticks: { color: tickColor, font: { size: 10 } } },
      y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 10 }, precision: 0 } },
    },
  }

  const trend = stats?.prediction_trend || []
  const trendData = {
    labels: trend.map((point) => {
      const date = new Date(`${point.date}T00:00:00`)
      return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })
    }),
    datasets: [
      {
        label: 'Predictions',
        data: trend.map((point) => point.count),
        borderColor: '#4f46e5',
        backgroundColor: (context) => {
          const { ctx, chartArea } = context.chart
          if (!chartArea) return 'rgba(79,70,229,0.15)'
          const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
          gradient.addColorStop(0, 'rgba(79,70,229,0.32)')
          gradient.addColorStop(1, 'rgba(79,70,229,0.02)')
          return gradient
        },
        fill: true,
        tension: 0.38,
        pointRadius: 2.5,
        pointHoverRadius: 5,
        borderWidth: 2.5,
      },
    ],
  }

  const topActions = stats?.top_actions || []
  const actionData = {
    labels: topActions.map((item) => titleCase(item.action)),
    datasets: [
      {
        label: 'Events',
        data: topActions.map((item) => item.count),
        backgroundColor: ['#4f46e5', '#0d9488', '#8b5cf6', '#f59e0b', '#0ea5e9', '#e11d48', '#10b981', '#64748b'],
        borderRadius: 7,
        borderSkipped: false,
        maxBarThickness: 26,
      },
    ],
  }

  const taskSplit = stats?.task_split || { regression: 0, classification: 0 }
  const splitTotal = (taskSplit.regression || 0) + (taskSplit.classification || 0)

  if (loading && !stats) {
    return (
      <div>
        <PageHeader eyebrow="Administration" title="Admin panel" description="Monitor usage, manage users and review the activity log." />
        <Card className="p-5"><TableSkeleton rows={6} cols={5} /></Card>
      </div>
    )
  }

  if (error && !stats) {
    return (
      <div>
        <PageHeader eyebrow="Administration" title="Admin panel" />
        <ErrorState message={error} onRetry={load} />
      </div>
    )
  }

  const s = stats?.stats || {}

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Admin panel"
        description="Platform-wide usage, user management and activity monitoring. Only administrators can open this page."
        actions={<Button variant="secondary" icon={RefreshCw} loading={loading} onClick={load}>Refresh</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Users" value={s.total_users ?? 0} hint={`${s.active_users ?? 0} active · ${s.admin_users ?? 0} admin`} icon={Users} tone="indigo" />
        <StatCard label="Datasets" value={s.total_datasets ?? 0} hint={`${s.total_trainings ?? 0} training runs · ${s.total_models ?? 0} models`} icon={Database} tone="sky" />
        <StatCard label="Predictions" value={s.total_predictions ?? 0} hint={`${s.single_predictions ?? 0} single · ${s.batch_predictions ?? 0} batch`} icon={Zap} tone="teal" />
        <StatCard label="Reports" value={s.total_reports ?? 0} hint="PDF and Excel files generated" icon={FileText} tone="violet" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <ChartCard title="Predictions in the last 14 days" subtitle="All users combined. Zero days are shown so gaps are visible." chartRef={trendRef} filename="admin-prediction-trend.png">
          {trend.length ? <ChartCanvas type="line" data={trendData} options={baseOptions} height="h-64" chartRef={trendRef} /> : <ChartEmpty />}
        </ChartCard>
        <div className="flex flex-col gap-5">
          <ChartCard title="Training runs by task" subtitle="Regression and classification split.">
            {splitTotal ? (
              <div>
                <ChartCanvas
                  type="doughnut"
                  height="h-44"
                  data={{
                    labels: ['Regression', 'Classification'],
                    datasets: [{ data: [taskSplit.regression, taskSplit.classification], backgroundColor: ['#4f46e5', '#0d9488'], borderWidth: 0, hoverOffset: 6 }],
                  }}
                  options={{ responsive: true, maintainAspectRatio: false, cutout: '64%', plugins: { legend: { position: 'bottom', labels: { color: tickColor, boxWidth: 10, boxHeight: 10, padding: 14, font: { size: 11 } } } } }}
                />
                <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-slate-400">{splitTotal} training {splitTotal === 1 ? 'run' : 'runs'} in total</p>
              </div>
            ) : <ChartEmpty message="No training runs yet." />}
          </ChartCard>
          <Card className="p-5">
            <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white">Platform totals</h3>
            <div className="mt-3 space-y-2.5 text-sm">
              {[
                ['Saved models', s.total_models ?? 0, BrainCircuit],
                ['Training runs', s.total_trainings ?? 0, BarChart3],
                ['Active users', `${s.active_users ?? 0} / ${s.total_users ?? 0}`, UserCheck],
              ].map(([label, value, Icon]) => (
                <div key={label} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
                  <span className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400"><Icon className="h-3.5 w-3.5" /> {label}</span>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{value}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <ChartCard title="Most common activity types" subtitle="The eight actions recorded most often across the platform." chartRef={actionsRef} filename="admin-top-actions.png" className="mt-5">
        {topActions.length ? (
          <ChartCanvas
            type="bar"
            height="h-64"
            chartRef={actionsRef}
            data={actionData}
            options={{ ...baseOptions, indexAxis: 'y', scales: { x: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 10 }, precision: 0 } }, y: { grid: { display: false }, ticks: { color: tickColor, font: { size: 10 } } } } }}
          />
        ) : <ChartEmpty message="No activity has been recorded yet." />}
      </ChartCard>

      <Card className="mt-5 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${tab === id ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}>
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          {tab === 'users' ? (
            <div className="relative sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input !py-2 !pl-9" placeholder="Search by name, email or role…" value={userQuery} onChange={(event) => setUserQuery(event.target.value)} aria-label="Search users" />
            </div>
          ) : (
            <div className="relative sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input !py-2 !pl-9" placeholder="Search action, detail or user email…" value={activityQuery} onChange={(event) => setActivityQuery(event.target.value)} aria-label="Search activity log" />
            </div>
          )}
        </div>

        {tab === 'users' ? (
          filteredUsers.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">No users match “{userQuery}”.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800">
                    <th className="th">User</th><th className="th">Role</th><th className="th">Status</th><th className="th">Records</th><th className="th">Joined</th><th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filteredUsers.map((item) => {
                    const isSelf = item.id === me?.id
                    const isBusy = busyId === item.id
                    const isAdmin = item.role === 'admin'
                    return (
                      <tr key={item.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="td">
                          <div className="flex items-center gap-3">
                            <div className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-teal-500 text-[11px] font-bold text-white">{(item.full_name || 'U').split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'U'}</div>
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{item.full_name}{isSelf ? <span className="chip bg-brand-50 text-[10px] text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">You</span> : null}</p>
                              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{item.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="td"><Badge tone={isAdmin ? 'violet' : 'slate'} icon={isAdmin ? ShieldCheck : undefined}>{isAdmin ? 'Admin' : 'Analyst'}</Badge></td>
                        <td className="td"><Badge tone={item.is_active ? 'emerald' : 'rose'}>{item.is_active ? 'Active' : 'Disabled'}</Badge></td>
                        <td className="td">
                          <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800" title="Datasets">DS {item.datasets}</span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800" title="Training runs">TR {item.trainings}</span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800" title="Predictions">PR {item.predictions}</span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800" title="Reports">RP {item.reports}</span>
                          </div>
                        </td>
                        <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(item.created_at)}</td>
                        <td className="td">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={isAdmin ? ShieldOff : ShieldCheck}
                              disabled={isBusy || isSelf}
                              title={isSelf ? 'You cannot change your own role' : isAdmin ? 'Make analyst' : 'Make admin'}
                              onClick={() => updateUser(item, { role: isAdmin ? 'user' : 'admin' }, `${item.email} is now ${isAdmin ? 'an analyst' : 'an administrator'}.`)}
                            >
                              {isAdmin ? 'Make analyst' : 'Make admin'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={item.is_active ? UserX : UserCheck}
                              disabled={isBusy || isSelf}
                              className={item.is_active ? 'text-amber-600 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-500/10' : 'text-emerald-600 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10'}
                              title={isSelf ? 'You cannot disable your own account' : undefined}
                              onClick={() => updateUser(item, { is_active: !item.is_active }, item.is_active ? `${item.email} can no longer sign in.` : `${item.email} can sign in again.`)}
                            >
                              {item.is_active ? 'Disable' : 'Enable'}
                            </Button>
                            <button type="button" disabled={isBusy || isSelf} onClick={() => setDeleteTarget(item)} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-rose-500/10 dark:hover:text-rose-300" title={isSelf ? 'You cannot delete your own account' : 'Delete user'} aria-label={`Delete ${item.email}`}>
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : activityLoading ? (
          <TableSkeleton rows={6} cols={4} />
        ) : activities.length === 0 ? (
          <div className="p-10 text-center">
            <Activity className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
            <p className="text-sm text-slate-500 dark:text-slate-400">{activityQuery ? `No activity matches “${activityQuery}”.` : 'No activity has been recorded yet.'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800"><th className="th">Action</th><th className="th">User</th><th className="th">Detail</th><th className="th">When</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {activities.map((item) => (
                  <tr key={item.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="td"><Badge tone={actionTone(item.action)}>{item.action}</Badge></td>
                    <td className="td whitespace-nowrap text-xs text-slate-600 dark:text-slate-300">{item.user_email || 'system'}</td>
                    <td className="td max-w-[420px] text-xs text-slate-500 dark:text-slate-400"><span title={item.detail}>{truncate(item.detail || '—', 96)}</span></td>
                    <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400"><span title={formatDate(item.created_at, true)}>{timeAgo(item.created_at)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">Showing {activities.length} of {activityTotal} matching events · newest first (up to 200 shown)</p>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete this user permanently?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button>
            <Button variant="danger" icon={Trash2} loading={deleting} onClick={confirmDelete}>Delete user and data</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <strong className="text-slate-900 dark:text-white">{deleteTarget?.full_name}</strong> ({deleteTarget?.email}) will be removed.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          <li>{deleteTarget?.datasets ?? 0} datasets and their uploaded files</li>
          <li>{deleteTarget?.trainings ?? 0} training runs, saved models and linked predictions</li>
          <li>{deleteTarget?.predictions ?? 0} predictions and {deleteTarget?.reports ?? 0} report files</li>
          <li>{deleteTarget?.api_keys ?? 0} API keys and the user’s activity entries</li>
        </ul>
        <p className="mt-3 text-xs font-semibold text-rose-600 dark:text-rose-300">This action cannot be undone.</p>
      </Modal>
    </div>
  )
}
