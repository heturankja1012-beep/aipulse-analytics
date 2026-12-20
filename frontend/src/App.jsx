import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import Brand from './components/Brand.jsx'
import Layout from './components/Layout.jsx'
import { Spinner } from './components/ui.jsx'
import { useAuth } from './context/AuthContext.jsx'
import AuthPage from './pages/AuthPage.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Datasets from './pages/Datasets.jsx'
import DatasetDetail from './pages/DatasetDetail.jsx'
import Train from './pages/Train.jsx'
import Models from './pages/Models.jsx'
import ModelDetail from './pages/ModelDetail.jsx'
import Predict from './pages/Predict.jsx'
import History from './pages/History.jsx'
import Reports from './pages/Reports.jsx'
import Profile from './pages/Profile.jsx'
import Admin from './pages/Admin.jsx'

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 dark:bg-slate-950">
      <Brand size="lg" />
      <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <Spinner size="sm" /> Loading your workspace…
      </div>
    </div>
  )
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />
  return children
}

function AdminRoute({ children }) {
  const { user } = useAuth()
  if (user?.role !== 'admin') {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-card dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">Administrator access required</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          This page is only available to administrator accounts. If you need access, ask an administrator to change your role.
        </p>
        <a href="/" className="btn-primary mt-5">Back to dashboard</a>
      </div>
    )
  }
  return children
}

function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (user) {
    const from = location.state?.from?.pathname
    return <Navigate to={from && from !== '/login' && from !== '/register' ? from : '/'} replace />
  }
  return children
}

function NotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-card dark:border-slate-800 dark:bg-slate-900">
      <p className="font-display text-6xl font-extrabold text-brand-600 dark:text-brand-400">404</p>
      <h1 className="mt-3 font-display text-xl font-bold text-slate-900 dark:text-white">This page does not exist</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">The link may be old, or the address may have a typing error.</p>
      <a href="/" className="btn-primary mt-5">Back to dashboard</a>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnlyRoute><AuthPage mode="login" /></PublicOnlyRoute>} />
      <Route path="/register" element={<PublicOnlyRoute><AuthPage mode="register" /></PublicOnlyRoute>} />

      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/datasets" element={<Datasets />} />
        <Route path="/datasets/:datasetId" element={<DatasetDetail />} />
        <Route path="/train" element={<Train />} />
        <Route path="/models" element={<Models />} />
        <Route path="/models/:trainingId" element={<ModelDetail />} />
        <Route path="/predict" element={<Predict />} />
        <Route path="/history" element={<History />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/admin" element={<AdminRoute><Admin /></AdminRoute>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
