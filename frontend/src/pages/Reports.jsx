import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, FileSpreadsheet, FileText, Sparkles, Trash2 } from 'lucide-react'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Modal, PageHeader, TableSkeleton } from '../components/ui.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, buildQuery, downloadFile, errorMessage } from '../lib/api.js'
import { formatBytes, formatDate, truncate } from '../lib/format.js'

export default function Reports() {
  const toast = useToast()
  const [reports, setReports] = useState([])
  const [trainings, setTrainings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [kindFilter, setKindFilter] = useState('all')
  const [runId, setRunId] = useState('')
  const [busy, setBusy] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [reportData, trainingData] = await Promise.all([
        api.get('/api/reports'),
        api.get('/api/trainings').catch(() => ({ items: [] })),
      ])
      setReports(reportData.items || [])
      const runs = trainingData.items || []
      setTrainings(runs)
      setRunId((current) => (runs.some((run) => run.id === current) ? current : runs[0]?.id || ''))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(() => reports.filter((report) => (kindFilter === 'all' ? true : report.kind === kindFilter)), [reports, kindFilter])

  const generateTrainingReport = async (format) => {
    if (!runId) {
      toast.warning('Choose a training run', 'Train a model first, then generate its report here.')
      return
    }
    setBusy(`generate-${format}`)
    try {
      const report = await api.post(`/api/reports/training/${runId}${buildQuery({ format })}`)
      await downloadFile(report.download_url, report.filename)
      toast.success('Report ready', `The ${format === 'pdf' ? 'PDF' : 'Excel'} training report was generated and downloaded. It includes the latest linked predictions.`)
      await load()
    } catch (err) {
      toast.error('Could not generate report', errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const download = async (report) => {
    setBusy(`download-${report.id}`)
    try {
      await downloadFile(report.download_url, report.filename)
    } catch (err) {
      toast.error('Download failed', errorMessage(err))
    } finally {
      setBusy('')
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.delete(`/api/reports/${deleteTarget.id}`)
      toast.success('Report deleted', deleteTarget.filename)
      setDeleteTarget(null)
      load()
    } catch (err) {
      toast.error('Could not delete report', errorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Automated reporting"
        title="Reports"
        description="Generate and download professional PDF and Excel reports with dataset details, model comparison, metrics, charts, predictions and limitations."
        actions={<Link to="/models" className="btn-secondary">Open models</Link>}
      />

      <Card className="mb-5 p-5 sm:p-6">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-center">
          <div>
            <Badge tone="indigo" icon={Sparkles}>Training report</Badge>
            <h2 className="mt-2.5 font-display text-lg font-bold text-slate-900 dark:text-white">Generate a complete model report</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              Each report includes 11 sections: dataset overview, preprocessing, algorithms, training results, model comparison, metrics, charts, linked predictions, feature importance, limitations, recommendations and a conclusion. Prediction-specific reports can be created from the Predict page or History.
            </p>
          </div>
          <div className="space-y-3">
            <div>
              <label htmlFor="report-run" className="label">Training run</label>
              <select id="report-run" className="input" value={runId} onChange={(event) => setRunId(event.target.value)} disabled={!trainings.length}>
                {!trainings.length ? <option value="">No training runs yet</option> : null}
                {trainings.map((run) => <option key={run.id} value={run.id}>{run.name} · {run.best_model_name} · {formatDate(run.created_at)}</option>)}
              </select>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button icon={FileText} loading={busy === 'generate-pdf'} disabled={Boolean(busy) || !trainings.length} onClick={() => generateTrainingReport('pdf')}>Generate PDF report</Button>
              <Button variant="secondary" icon={FileSpreadsheet} loading={busy === 'generate-excel'} disabled={Boolean(busy) || !trainings.length} onClick={() => generateTrainingReport('excel')}>Generate Excel report</Button>
            </div>
            {!trainings.length ? <p className="text-xs text-slate-500 dark:text-slate-400">Train a model first. <Link to="/train" className="font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Go to Train →</Link></p> : null}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Saved reports</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Files you generated. Download them again at any time.</p>
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {[['all', 'All'], ['training', 'Training'], ['prediction', 'Prediction']].map(([value, label]) => (
              <button key={value} type="button" onClick={() => setKindFilter(value)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${kindFilter === value ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}>{label}</button>
            ))}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : error ? (
          <div className="p-5"><ErrorState message={error} onRetry={load} /></div>
        ) : reports.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No reports yet"
            description="Generate a training report above, or download a prediction report from the Predict page or History. All generated files are listed here."
          />
        ) : filtered.length === 0 ? (
          <EmptyState icon={FileText} title="No reports of this type" description="Switch the filter back to All to see every saved report." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] text-left">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800">
                  <th className="th">Report file</th><th className="th">Type</th><th className="th">Format</th><th className="th">Linked record</th><th className="th">Size</th><th className="th">Created</th><th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filtered.map((report) => {
                  const isPdf = report.format === 'pdf'
                  return (
                    <tr key={report.id} className="group transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="td">
                        <div className="flex items-center gap-3">
                          <div className={`grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl ${isPdf ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300' : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300'}`}>{isPdf ? <FileText className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />}</div>
                          <div className="min-w-0"><p className="max-w-[300px] truncate font-mono text-xs font-semibold text-slate-800 dark:text-slate-100" title={report.filename}>{report.filename}</p><p className="mt-0.5 font-mono text-[10px] text-slate-400">#{report.id.slice(0, 8)}</p></div>
                        </div>
                      </td>
                      <td className="td"><Badge tone={report.kind === 'training' ? 'indigo' : 'violet'}>{report.kind === 'training' ? 'Training report' : 'Prediction report'}</Badge></td>
                      <td className="td"><Badge tone={isPdf ? 'rose' : 'emerald'}>{isPdf ? 'PDF' : 'Excel'}</Badge></td>
                      <td className="td">
                        {report.training_id ? <Link to={`/models/${report.training_id}`} className="font-mono text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400" title="Open training run">{truncate(report.training_id, 10)} →</Link> : <span className="text-xs text-slate-400">—</span>}
                        {report.prediction_id ? <p className="mt-0.5 font-mono text-[10px] text-slate-400">prediction {truncate(report.prediction_id, 10)}</p> : <p className="mt-0.5 text-[10px] text-slate-400">latest linked predictions included</p>}
                      </td>
                      <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatBytes(report.size_bytes)}</td>
                      <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(report.created_at, true)}</td>
                      <td className="td">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="secondary" size="sm" icon={Download} loading={busy === `download-${report.id}`} disabled={Boolean(busy)} onClick={() => download(report)}>Download</Button>
                          <button type="button" onClick={() => setDeleteTarget(report)} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300" title="Delete report" aria-label="Delete report"><Trash2 className="h-4 w-4" /></button>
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

      <Callout tone="slate" className="mt-5" icon={FileText}>
        Reports are generated on the server and saved privately in your account. A report is a snapshot: if you retrain or add predictions later, generate a new report to include the latest results.
      </Callout>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete this report?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Keep report</Button>
            <Button variant="danger" icon={Trash2} loading={deleting} onClick={confirmDelete}>Delete file</Button>
          </>
        }
      >
        <Callout tone="amber" title="The saved file will be removed">
          <strong className="break-all font-mono text-xs">{deleteTarget?.filename}</strong> will be deleted from the server. You can generate it again later from the training run, Predict page or History.
        </Callout>
      </Modal>
    </div>
  )
}
