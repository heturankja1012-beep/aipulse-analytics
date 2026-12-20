import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Lock,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  UserCircle,
} from 'lucide-react'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, PageHeader, Spinner } from '../components/ui.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, errorMessage } from '../lib/api.js'
import { formatDate } from '../lib/format.js'

const EMPTY_PASSWORDS = { current: '', next: '', confirm: '' }

export default function Profile() {
  const { user, refreshUser } = useAuth()
  const toast = useToast()
  const [name, setName] = useState(user?.full_name || '')
  const [profileBusy, setProfileBusy] = useState(false)
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS)
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [keys, setKeys] = useState([])
  const [keysLoading, setKeysLoading] = useState(true)
  const [keysError, setKeysError] = useState('')
  const [keyName, setKeyName] = useState('')
  const [keyBusy, setKeyBusy] = useState(false)
  const [newKey, setNewKey] = useState('')
  const [copied, setCopied] = useState('')
  const [revokeTarget, setRevokeTarget] = useState(null)

  const baseUrl = useMemo(() => (import.meta.env.VITE_API_URL || window.location.origin).replace(/\/$/, ''), [])

  const loadKeys = useCallback(async () => {
    setKeysLoading(true)
    setKeysError('')
    try {
      const data = await api.get('/api/auth/api-keys')
      setKeys(data.items || [])
    } catch (err) {
      setKeysError(errorMessage(err))
    } finally {
      setKeysLoading(false)
    }
  }, [])

  useEffect(() => {
    loadKeys()
  }, [loadKeys])

  useEffect(() => {
    setName(user?.full_name || '')
  }, [user?.full_name])

  const copyText = async (text, label = 'Text') => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(label)
      window.setTimeout(() => setCopied(''), 1800)
      toast.success('Copied', `${label} copied to the clipboard.`)
    } catch {
      toast.error('Copy failed', 'Select the text and copy it manually.')
    }
  }

  const saveProfile = async (event) => {
    event.preventDefault()
    if (name.trim().length < 2) {
      toast.error('Check your name', 'Enter your full name (at least 2 characters).')
      return
    }
    setProfileBusy(true)
    try {
      await api.put('/api/auth/me', { full_name: name.trim() })
      await refreshUser()
      toast.success('Profile updated', 'Your display name was saved.')
    } catch (err) {
      toast.error('Could not update profile', errorMessage(err))
    } finally {
      setProfileBusy(false)
    }
  }

  const savePassword = async (event) => {
    event.preventDefault()
    if (!passwords.current) {
      toast.error('Enter your current password')
      return
    }
    if (passwords.next.length < 8 || !/[A-Za-z]/.test(passwords.next) || !/\d/.test(passwords.next)) {
      toast.error('Weak password', 'Use at least 8 characters with at least one letter and one number.')
      return
    }
    if (passwords.next !== passwords.confirm) {
      toast.error('Passwords do not match', 'Type the new password again in the confirm field.')
      return
    }
    setPasswordBusy(true)
    try {
      await api.put('/api/auth/me', { current_password: passwords.current, new_password: passwords.next })
      setPasswords(EMPTY_PASSWORDS)
      toast.success('Password changed', 'Use your new password the next time you sign in.')
    } catch (err) {
      toast.error('Could not change password', errorMessage(err))
    } finally {
      setPasswordBusy(false)
    }
  }

  const createKey = async (event) => {
    event.preventDefault()
    if (keyName.trim().length < 2) {
      toast.error('Name your key', 'Use at least 2 characters, for example "Mobile app".')
      return
    }
    setKeyBusy(true)
    try {
      const data = await api.post('/api/auth/api-keys', { name: keyName.trim() })
      setNewKey(data.key)
      setKeyName('')
      await loadKeys()
      toast.success('API key created', 'Copy the key now. It is shown only once.')
    } catch (err) {
      toast.error('Could not create API key', errorMessage(err))
    } finally {
      setKeyBusy(false)
    }
  }

  const confirmRevoke = async () => {
    if (!revokeTarget) return
    try {
      await api.delete(`/api/auth/api-keys/${revokeTarget.id}`)
      toast.success('API key revoked', revokeTarget.name)
      setRevokeTarget(null)
      await loadKeys()
    } catch (err) {
      toast.error('Could not revoke key', errorMessage(err))
    }
  }

  const curlExample = `curl -X POST "${baseUrl}/api/v1/predict" \\
  -H "X-API-Key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model_id": "YOUR_MODEL_ID",
    "inputs": { "feature_one": 10, "feature_two": "category" }
  }'`

  const initials = (user?.full_name || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  if (!user) return null

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Profile & API access"
        description="Manage your profile, change your password, create API keys for external apps and read the REST API guide."
        actions={<a href="/docs" target="_blank" rel="noreferrer" className="btn-secondary"><BookOpen className="h-4 w-4" /> Open API docs</a>}
      />

      <div className="grid gap-5 xl:grid-cols-2">
        {/* Profile */}
        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <div className="grid h-14 w-14 flex-shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-teal-500 font-display text-lg font-extrabold text-white shadow-lift">{initials || 'U'}</div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold text-slate-900 dark:text-white">{user.full_name}</h2>
              <p className="truncate text-sm text-slate-500 dark:text-slate-400">{user.email}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <Badge tone={user.role === 'admin' ? 'violet' : 'indigo'} icon={user.role === 'admin' ? ShieldCheck : UserCircle}>{user.role === 'admin' ? 'Administrator' : 'Analyst'}</Badge>
                <span className="text-[11px] text-slate-400">Member since {formatDate(user.created_at)}</span>
              </div>
            </div>
          </div>
          <form onSubmit={saveProfile} className="mt-6 space-y-4">
            <div>
              <label htmlFor="profile-name" className="label">Full name</label>
              <input id="profile-name" className="input" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} autoComplete="name" />
            </div>
            <div>
              <label htmlFor="profile-email" className="label">Email address</label>
              <input id="profile-email" className="input" value={user.email} disabled readOnly />
              <p className="hint">Email addresses are used to sign in and cannot be changed here.</p>
            </div>
            <Button type="submit" icon={Save} loading={profileBusy} disabled={name.trim() === user.full_name}>Save profile</Button>
          </form>
        </Card>

        {/* Password */}
        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"><Lock className="h-5 w-5" /></div>
            <div><h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Change password</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Passwords are hashed with PBKDF2-SHA256 and a random salt.</p></div>
          </div>
          <form onSubmit={savePassword} className="mt-6 space-y-4">
            <div>
              <label htmlFor="current-password" className="label">Current password</label>
              <input id="current-password" type="password" autoComplete="current-password" className="input" value={passwords.current} onChange={(event) => setPasswords({ ...passwords, current: event.target.value })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="new-password" className="label">New password</label>
                <input id="new-password" type="password" autoComplete="new-password" className="input" placeholder="8+ characters, letter + number" value={passwords.next} onChange={(event) => setPasswords({ ...passwords, next: event.target.value })} />
              </div>
              <div>
                <label htmlFor="confirm-password" className="label">Confirm new password</label>
                <input id="confirm-password" type="password" autoComplete="new-password" className="input" placeholder="Repeat new password" value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} />
              </div>
            </div>
            <Button type="submit" variant="secondary" icon={ShieldCheck} loading={passwordBusy}>Update password</Button>
          </form>
        </Card>

        {/* API keys */}
        <Card className="p-5 sm:p-6 xl:col-span-2">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-300"><KeyRound className="h-5 w-5" /></div>
              <div><h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">API keys</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Use a key in the <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">X-API-Key</code> header to call the REST API from your own apps.</p></div>
            </div>
            <form onSubmit={createKey} className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <input className="input py-2 sm:w-56" placeholder="Key name, e.g. Mobile app" value={keyName} onChange={(event) => setKeyName(event.target.value)} maxLength={80} aria-label="New API key name" />
              <Button type="submit" icon={Plus} loading={keyBusy}>Create key</Button>
            </form>
          </div>

          {newKey ? (
            <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/25 dark:bg-emerald-500/[0.07]">
              <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200">Copy this key now. It will not be shown again.</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="flex-1 break-all rounded-lg border border-emerald-200 bg-white px-3 py-2.5 font-mono text-xs text-slate-800 dark:border-emerald-500/20 dark:bg-slate-950/60 dark:text-emerald-200">{newKey}</code>
                <Button variant="secondary" size="sm" icon={copied === 'API key' ? Check : Copy} onClick={() => copyText(newKey, 'API key')}>{copied === 'API key' ? 'Copied' : 'Copy key'}</Button>
                <Button variant="ghost" size="sm" onClick={() => setNewKey('')}>Hide</Button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-emerald-700/80 dark:text-emerald-300/80">Only a hash of the key is stored on the server. If you lose the key, revoke it and create a new one.</p>
            </div>
          ) : null}

          {keysLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Spinner size="sm" /> Loading keys…</div>
          ) : keysError ? (
            <div className="mt-4"><ErrorState message={keysError} onRetry={loadKeys} /></div>
          ) : keys.length === 0 ? (
            <EmptyState icon={KeyRound} title="No API keys yet" description="Create a key above to connect another application to your trained models." className="!py-8" />
          ) : (
            <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[680px] text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60"><tr><th className="th !py-2.5">Name</th><th className="th !py-2.5">Prefix</th><th className="th !py-2.5">Created</th><th className="th !py-2.5">Last used</th><th className="th !py-2.5 text-right">Action</th></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {keys.map((key) => (
                    <tr key={key.id}>
                      <td className="td !py-3 font-semibold text-slate-800 dark:text-slate-100">{key.name}</td>
                      <td className="td !py-3 font-mono text-xs text-slate-500 dark:text-slate-400">{key.prefix}</td>
                      <td className="td !py-3 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(key.created_at, true)}</td>
                      <td className="td !py-3 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{key.last_used_at ? formatDate(key.last_used_at, true) : 'Never'}</td>
                      <td className="td !py-3 text-right"><Button variant="ghost" size="sm" icon={Trash2} className="text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10" onClick={() => setRevokeTarget(key)}>Revoke</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* REST API docs */}
        <Card className="p-5 sm:p-6 xl:col-span-2">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><BookOpen className="h-5 w-5" /></div>
            <div><h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">REST API for external applications</h2><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Send JSON requests to integrate predictions into another app, script or website.</p></div>
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60"><tr><th className="th !py-2.5">Method</th><th className="th !py-2.5">Endpoint</th><th className="th !py-2.5">Purpose</th></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {[
                    ['POST', '/api/auth/login', 'Get a bearer token with email and password'],
                    ['GET', '/api/v1/models', 'List your trained models'],
                    ['GET', '/api/v1/models/{id}', 'Get one model, its features and metrics'],
                    ['POST', '/api/v1/predict', 'Predict one record and get explanations'],
                    ['GET', '/api/health', 'Check that the API is running (no key needed)'],
                  ].map(([method, path, purpose]) => (
                    <tr key={path}><td className="td !py-2.5"><Badge tone={method === 'GET' ? 'sky' : 'indigo'}>{method}</Badge></td><td className="td !py-2.5 font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">{path}</td><td className="td !py-2.5 text-xs text-slate-500 dark:text-slate-400">{purpose}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Example: predict with an API key</p><button type="button" onClick={() => copyText(curlExample, 'curl example')} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10">{copied === 'curl example' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied === 'curl example' ? 'Copied' : 'Copy'}</button></div>
              <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-200 ring-1 ring-slate-800">{curlExample}</pre>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">You can also send <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">Authorization: Bearer &lt;token&gt;</code> instead of an API key. Every API prediction is saved to your history. Find a model ID from the Predict page URL or <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">GET /api/v1/models</code>.</p>
            </div>
          </div>
          <Callout tone="amber" className="mt-5" title="Keep API keys private">
            Do not put keys in front-end code or public repositories. Revoke a key immediately if it leaks. API keys have the same access as your account.
          </Callout>
        </Card>
      </div>

      {/* Revoke modal */}
      {revokeTarget ? (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && setRevokeTarget(null)}>
          <div className="w-full max-w-md animate-fade-in rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">Revoke this API key?</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">Apps using <strong className="text-slate-800 dark:text-slate-200">{revokeTarget.name}</strong> ({revokeTarget.prefix}) will stop working immediately. This cannot be undone.</p>
            <div className="mt-5 flex justify-end gap-2.5">
              <Button variant="secondary" onClick={() => setRevokeTarget(null)}>Keep key</Button>
              <Button variant="danger" icon={Trash2} onClick={confirmRevoke}>Revoke key</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
