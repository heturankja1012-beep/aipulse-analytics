import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BarChart3,
  BrainCircuit,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Zap,
} from 'lucide-react'
import Brand from '../components/Brand.jsx'
import { Button, Spinner } from '../components/ui.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useTheme } from '../context/ThemeContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { errorMessage } from '../lib/api.js'

const FEATURES = [
  { icon: BrainCircuit, title: 'Compare 7+ model families', text: 'Linear, tree, ensemble, SVM, KNN and neural models in one run.' },
  { icon: BarChart3, title: 'Honest evaluation', text: 'Cross-validation selects the model. A held-out test set reports the score.' },
  { icon: Sparkles, title: 'Explainable predictions', text: 'See which inputs pushed each result up or down in plain language.' },
  { icon: FileSpreadsheet, title: 'Ready-to-submit reports', text: 'Download a full PDF or Excel report with charts, metrics and limitations.' },
]

export default function AuthPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, login, register } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  const toast = useToast()
  const isRegister = location.pathname === '/register'
  const [form, setForm] = useState({ fullName: '', email: '', password: '', confirm: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setError('')
    setForm({ fullName: '', email: '', password: '', confirm: '' })
  }, [isRegister])

  if (user) return <Navigate to={location.state?.from?.pathname || '/'} replace />

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))

  const validate = () => {
    if (isRegister && form.fullName.trim().length < 2) return 'Enter your full name.'
    if (!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(form.email.trim())) return 'Enter a valid email address.'
    if (form.password.length < 8) return 'Password must have at least 8 characters.'
    if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) return 'Password must contain at least one letter and one number.'
    if (isRegister && form.password !== form.confirm) return 'The passwords do not match.'
    return ''
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const problem = validate()
    if (problem) {
      setError(problem)
      return
    }
    setSubmitting(true)
    setError('')
    try {
      if (isRegister) {
        await register(form.fullName.trim(), form.email.trim(), form.password)
        toast.success('Account created', 'Welcome to AIPulse Analytics.')
      } else {
        await login(form.email.trim(), form.password)
        toast.success('Welcome back', 'You are signed in.')
      }
      navigate(location.state?.from?.pathname || '/', { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const fillDemo = () => {
    setForm({ fullName: '', email: 'admin@aipulse.ai', password: 'Admin@12345!', confirm: '' })
    setError('')
  }

  return (
    <div className="grid min-h-screen bg-slate-50 dark:bg-slate-950 lg:grid-cols-[1.02fr_1fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-slate-950 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div className="pointer-events-none absolute inset-0 grid-bg opacity-[0.18]" />
        <div className="pointer-events-none absolute -left-28 -top-28 h-[420px] w-[420px] rounded-full bg-brand-600/35 blur-[110px]" />
        <div className="pointer-events-none absolute -bottom-32 -right-24 h-[440px] w-[440px] rounded-full bg-teal-500/25 blur-[120px]" />
        <div className="pointer-events-none absolute right-16 top-24 h-40 w-40 rounded-full border border-white/10" />
        <div className="relative">
          <Brand light />
        </div>

        <div className="relative max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-200">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-400" /> AI prediction &amp; analytics platform
          </span>
          <h1 className="mt-6 font-display text-[42px] font-extrabold leading-[1.08] tracking-tight xl:text-[52px]">
            Turn your data into
            <span className="block bg-gradient-to-r from-brand-300 via-indigo-200 to-teal-300 bg-clip-text text-transparent">confident decisions.</span>
          </h1>
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-slate-300">
            Upload a dataset, train and compare machine learning models, predict new outcomes, and understand every result. Built for real analysis, not just demos.
          </p>

          {/* Decorative analytics preview */}
          <div className="mt-9 rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Model performance</p>
                <p className="mt-1 font-display text-2xl font-bold">R² 0.91 <span className="text-xs font-medium text-teal-300">↑ strong fit</span></p>
              </div>
              <div className="flex gap-1.5">
                <span className="rounded-md bg-brand-500/30 px-2 py-1 text-[10px] font-semibold text-brand-100">CV selected</span>
                <span className="rounded-md bg-teal-500/20 px-2 py-1 text-[10px] font-semibold text-teal-200">Held-out test</span>
              </div>
            </div>
            <div className="mt-4 flex h-28 items-end gap-2">
              {[38, 52, 44, 66, 58, 74, 69, 86, 78, 92, 84, 97].map((height, index) => (
                <div key={index} className="flex-1 rounded-t-md bg-gradient-to-t from-brand-500/50 to-teal-300/90" style={{ height: `${height}%` }} />
              ))}
            </div>
            <div className="mt-2 flex justify-between text-[9px] uppercase tracking-wider text-slate-500">
              <span>Model comparison</span><span>Best model highlighted</span>
            </div>
          </div>
        </div>

        <div className="relative grid grid-cols-2 gap-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon
            return (
              <div key={feature.title} className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                <Icon className="h-4 w-4 text-teal-300" />
                <p className="mt-2 text-[13px] font-semibold text-white">{feature.title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{feature.text}</p>
              </div>
            )
          })}
        </div>
      </aside>

      {/* Form panel */}
      <main className="relative flex min-h-screen flex-col justify-center px-5 py-10 sm:px-10 lg:px-14 xl:px-20">
        <div className="absolute right-5 top-5 flex items-center gap-2 sm:right-8 sm:top-7">
          <button type="button" onClick={toggleTheme} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-500 shadow-sm transition hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-white" aria-label="Toggle colour mode">
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
        <div className="mx-auto w-full max-w-[420px] animate-fade-in">
          <div className="mb-9 lg:hidden">
            <Brand />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand-600 dark:text-brand-400">{isRegister ? 'Create your workspace' : 'Welcome back'}</p>
          <h2 className="mt-2 font-display text-[30px] font-extrabold tracking-tight text-slate-900 dark:text-white">{isRegister ? 'Start predicting with confidence' : 'Sign in to AIPulse'}</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {isRegister ? 'Free account. Your datasets, models and reports stay private to you.' : 'Use your account to open your dashboards, models and prediction history.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4" noValidate>
            {isRegister ? (
              <div>
                <label htmlFor="fullName" className="label">Full name</label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input id="fullName" name="fullName" autoComplete="name" className="input pl-10" placeholder="e.g. Aditi Sharma" value={form.fullName} onChange={update('fullName')} />
                </div>
              </div>
            ) : null}
            <div>
              <label htmlFor="email" className="label">Email address</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input id="email" name="email" type="email" autoComplete="email" className="input pl-10" placeholder="you@example.com" value={form.email} onChange={update('email')} />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="label">Password</label>
                {!isRegister ? <button type="button" onClick={fillDemo} className="mb-1.5 text-[11px] font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Use demo admin</button> : null}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={isRegister ? 'new-password' : 'current-password'} className="input pl-10 pr-11" placeholder={isRegister ? 'At least 8 characters' : 'Enter your password'} value={form.password} onChange={update('password')} />
                <button type="button" onClick={() => setShowPassword((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:text-slate-600 dark:hover:text-slate-200" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {isRegister ? <p className="hint">Use 8 or more characters with at least one letter and one number.</p> : null}
            </div>
            {isRegister ? (
              <div>
                <label htmlFor="confirm" className="label">Confirm password</label>
                <div className="relative">
                  <ShieldCheck className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input id="confirm" name="confirm" type={showPassword ? 'text' : 'password'} autoComplete="new-password" className="input pl-10" placeholder="Repeat your password" value={form.confirm} onChange={update('confirm')} />
                </div>
              </div>
            ) : null}

            {error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm font-medium text-rose-700 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300" role="alert">
                {error}
              </div>
            ) : null}

            <Button type="submit" loading={submitting} className="mt-1 w-full py-3 text-[15px]" icon={submitting ? undefined : ArrowRight}>
              {submitting ? (isRegister ? 'Creating account…' : 'Signing in…') : isRegister ? 'Create free account' : 'Sign in to dashboard'}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {isRegister ? (
              <>Already have an account? <Link to="/login" className="font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Sign in</Link></>
            ) : (
              <>New to AIPulse? <Link to="/register" className="font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Create an account</Link></>
            )}
          </div>

          {!isRegister ? (
            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <p className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200"><Zap className="h-3.5 w-3.5 text-amber-500" /> Demo administrator</p>
              <p className="mt-1"><span className="font-mono text-slate-700 dark:text-slate-300">admin@aipulse.ai</span> · <span className="font-mono text-slate-700 dark:text-slate-300">Admin@12345!</span></p>
              <p className="mt-1">Change this password or set <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">ADMIN_PASSWORD</code> before deployment.</p>
            </div>
          ) : (
            <div className="mt-6 flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-500" />
              <span>Passwords are hashed with PBKDF2. Uploads are validated for type, size and content before they are stored.</span>
            </div>
          )}
        </div>
        <p className="mx-auto mt-10 w-full max-w-[420px] text-center text-[11px] text-slate-400 dark:text-slate-600">© {new Date().getFullYear()} AIPulse Analytics · Responsible AI prediction platform</p>
      </main>
    </div>
  )
}
