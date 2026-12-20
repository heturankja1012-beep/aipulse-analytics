import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CloudUpload,
  Database,
  FileJson,
  FileSpreadsheet,
  FileText,
  Plus,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Modal, PageHeader, ProgressBar, Spinner, TableSkeleton, Toggle } from '../components/ui.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { api, errorMessage } from '../lib/api.js'
import { formatDate, formatNumber, truncate } from '../lib/format.js'

function fileIcon(type) {
  if (type === 'json') return FileJson
  if (type === 'xlsx') return FileSpreadsheet
  return FileText
}

function qualityTone(score) {
  if (score >= 85) return 'emerald'
  if (score >= 70) return 'teal'
  if (score >= 55) return 'amber'
  return 'rose'
}

function parseCsvLine(line) {
  const cells = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === ',' && !inQuotes) {
      cells.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  cells.push(current.trim())
  return cells
}

function parseTableText(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
  if (lines.length < 2) throw new Error('Enter a header row and at least one data row.')
  const headers = parseCsvLine(lines[0]).map((h) => h.trim())
  if (headers.some((h) => !h)) throw new Error('Every column needs a name in the first row.')
  if (new Set(headers).size !== headers.length) throw new Error('Column names must be unique.')
  if (headers.length < 2) throw new Error('Add at least two columns: one feature and one target.')
  const rows = lines.slice(1).map((line, index) => {
    const cells = parseCsvLine(line)
    if (cells.length > headers.length && cells.slice(headers.length).some((c) => c !== '')) {
      throw new Error(`Row ${index + 2} has more values than the header. Check for extra commas.`)
    }
    return Object.fromEntries(headers.map((header, i) => [header, cells[i] ?? '']))
  })
  return { headers, rows }
}

const MANUAL_SAMPLE = `area_sqft,bedrooms,location,age_years,price
1200,2,suburban,12,262000
1650,3,urban,5,355000
2100,4,suburban,18,332000
980,2,rural,30,168000
2800,5,urban,2,512000
1450,3,rural,9,238000`

export default function Datasets() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const toast = useToast()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [uploadOpen, setUploadOpen] = useState(searchParams.get('upload') === '1')
  const [manualOpen, setManualOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  // Upload state
  const [file, setFile] = useState(null)
  const [meta, setMeta] = useState({ name: '', description: '' })
  const [dragOver, setDragOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const fileInputRef = useRef(null)

  // Manual state
  const [manual, setManual] = useState({ name: '', description: '', text: '' })
  const [manualError, setManualError] = useState('')
  const [manualBusy, setManualBusy] = useState(false)
  const manualPreview = useMemo(() => {
    if (!manual.text.trim()) return null
    try {
      const parsed = parseTableText(manual.text)
      return { ...parsed, error: '' }
    } catch (err) {
      return { headers: [], rows: [], error: err.message }
    }
  }, [manual.text])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.get('/api/datasets')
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
    if (!needle) return items
    return items.filter((item) => `${item.name} ${item.description} ${item.original_filename}`.toLowerCase().includes(needle))
  }, [items, query])

  const resetUpload = () => {
    setFile(null)
    setMeta({ name: '', description: '' })
    setUploadError('')
    setDragOver(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const closeUpload = () => {
    if (uploading) return
    setUploadOpen(false)
    resetUpload()
  }

  const chooseFile = (chosen) => {
    if (!chosen) return
    const ext = chosen.name.split('.').pop()?.toLowerCase()
    if (!['csv', 'xlsx', 'json'].includes(ext)) {
      setUploadError('Unsupported file type. Use a CSV, XLSX or JSON file.')
      return
    }
    if (chosen.size > 15 * 1024 * 1024) {
      setUploadError('The file is larger than 15 MB. Reduce the file size and try again.')
      return
    }
    setUploadError('')
    setFile(chosen)
    setMeta((current) => ({ ...current, name: current.name || chosen.name.replace(/\.[^.]+$/, '') }))
  }

  const submitUpload = async (event) => {
    event.preventDefault()
    if (!file) {
      setUploadError('Choose a CSV, XLSX or JSON file first.')
      return
    }
    setUploading(true)
    setUploadError('')
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('name', meta.name.trim() || file.name.replace(/\.[^.]+$/, ''))
      form.append('description', meta.description.trim())
      const dataset = await api.upload('/api/datasets/upload', form)
      toast.success('Dataset uploaded', `${dataset.name} · ${formatNumber(dataset.row_count, 0)} rows · quality ${dataset.quality_score}/100`)
      closeUpload()
      navigate(`/datasets/${dataset.id}`)
    } catch (err) {
      setUploadError(errorMessage(err))
    } finally {
      setUploading(false)
    }
  }

  const openManual = () => {
    setManual({ name: '', description: '', text: '' })
    setManualError('')
    setManualOpen(true)
  }

  const submitManual = async (event) => {
    event.preventDefault()
    if (manual.name.trim().length < 2) {
      setManualError('Give the dataset a name with at least 2 characters.')
      return
    }
    if (!manualPreview || manualPreview.error) {
      setManualError(manualPreview?.error || 'Enter your data as CSV text.')
      return
    }
    setManualBusy(true)
    setManualError('')
    try {
      const dataset = await api.post('/api/datasets/manual', {
        name: manual.name.trim(),
        description: manual.description.trim(),
        columns: manualPreview.headers,
        rows: manualPreview.rows,
      })
      toast.success('Dataset created', `${dataset.row_count} rows saved with quality score ${dataset.quality_score}/100.`)
      setManualOpen(false)
      navigate(`/datasets/${dataset.id}`)
    } catch (err) {
      setManualError(errorMessage(err))
    } finally {
      setManualBusy(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.delete(`/api/datasets/${deleteTarget.id}`)
      toast.success('Dataset deleted', deleteTarget.name)
      setDeleteTarget(null)
      load()
    } catch (err) {
      toast.error('Could not delete dataset', errorMessage(err))
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Data management"
        title="Datasets"
        description="Upload or enter data, inspect data quality, fix issues and prepare features for training."
        actions={
          <>
            <Button variant="secondary" icon={Table2} onClick={openManual}>Enter data manually</Button>
            <Button icon={Upload} onClick={() => setUploadOpen(true)}>Upload dataset</Button>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {[
          { icon: CloudUpload, title: 'Upload a file', text: 'CSV, XLSX or JSON up to 15 MB' },
          { icon: Wand2, title: 'Automatic checks', text: 'Missing values, duplicates and quality score' },
          { icon: Sparkles, title: 'Ready to train', text: 'Pick any numeric or text target column' },
        ].map((item) => (
          <div key={item.title} className="card-muted flex items-center gap-3 px-4 py-3">
            <div className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl bg-white text-brand-600 shadow-sm dark:bg-slate-800 dark:text-brand-300"><item.icon className="h-4 w-4" /></div>
            <div className="min-w-0"><p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{item.title}</p><p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{item.text}</p></div>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input py-2 pl-9" placeholder="Search datasets…" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search datasets" />
          </div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{items.length} dataset{items.length === 1 ? '' : 's'} in your workspace</p>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : error ? (
          <div className="p-5"><ErrorState message={error} onRetry={load} /></div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Database}
            title="No datasets yet"
            description="Upload a CSV, XLSX or JSON file, or paste rows manually. You can also use the sample files in the sample_data folder."
            action={
              <>
                <Button icon={Upload} onClick={() => setUploadOpen(true)}>Upload dataset</Button>
                <Button variant="secondary" icon={Table2} onClick={openManual}>Enter data manually</Button>
              </>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState icon={Search} title="No matching datasets" description={`Nothing matches “${query}”. Try another search.`} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800">
                  <th className="th">Dataset</th><th className="th">Size</th><th className="th">Quality</th><th className="th">Issues</th><th className="th">Status</th><th className="th">Added</th><th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filtered.map((ds) => {
                  const Icon = fileIcon(ds.file_type)
                  const tone = qualityTone(ds.quality_score)
                  const issues = []
                  if (ds.missing_pct > 0) issues.push(`${ds.missing_pct}% missing`)
                  if (ds.duplicate_rows > 0) issues.push(`${ds.duplicate_rows} duplicates`)
                  return (
                    <tr key={ds.id} className="group transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="td">
                        <div className="flex items-start gap-3">
                          <div className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><Icon className="h-4 w-4" /></div>
                          <div className="min-w-0">
                            <Link to={`/datasets/${ds.id}`} className="font-semibold text-slate-900 transition group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-300">{ds.name}</Link>
                            <p className="mt-0.5 max-w-[240px] truncate text-xs text-slate-500 dark:text-slate-400" title={ds.description || ds.original_filename}>{ds.description || ds.original_filename}</p>
                          </div>
                        </div>
                      </td>
                      <td className="td whitespace-nowrap"><span className="font-semibold text-slate-800 dark:text-slate-100">{formatNumber(ds.row_count, 0)}</span> <span className="text-xs text-slate-400">rows × {ds.column_count} cols</span></td>
                      <td className="td">
                        <div className="w-32">
                          <div className="mb-1.5 flex items-center justify-between"><Badge tone={tone}>{ds.quality_grade} · {formatNumber(ds.quality_score, 0)}</Badge></div>
                          <ProgressBar value={ds.quality_score} color={tone === 'emerald' ? 'bg-emerald-500' : tone === 'teal' ? 'bg-teal-500' : tone === 'amber' ? 'bg-amber-500' : 'bg-rose-500'} />
                        </div>
                      </td>
                      <td className="td">
                        {issues.length ? (
                          <div className="flex flex-wrap gap-1.5">{issues.map((issue) => <Badge key={issue} tone="amber">{issue}</Badge>)}</div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Clean</span>
                        )}
                      </td>
                      <td className="td">{ds.is_cleaned ? <Badge tone="teal" icon={Wand2}>Cleaned</Badge> : <Badge tone="slate">Raw data</Badge>}</td>
                      <td className="td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{formatDate(ds.created_at)}</td>
                      <td className="td">
                        <div className="flex items-center justify-end gap-1">
                          <Link to={`/datasets/${ds.id}`} className="rounded-lg p-2 text-slate-400 transition hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-500/10 dark:hover:text-brand-300" title="Open dataset" aria-label={`Open ${ds.name}`}><ChevronRight className="h-4 w-4" /></Link>
                          <button type="button" onClick={() => setDeleteTarget(ds)} className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300" title="Delete dataset" aria-label={`Delete ${ds.name}`}><Trash2 className="h-4 w-4" /></button>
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

      {/* Upload modal */}
      <Modal
        open={uploadOpen}
        onClose={closeUpload}
        title="Upload a dataset"
        subtitle="CSV, Excel (.xlsx) or JSON. Maximum 15 MB and 50,000 rows."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={closeUpload} disabled={uploading}>Cancel</Button>
            <Button type="submit" form="upload-form" loading={uploading} icon={Upload}>{uploading ? 'Uploading & checking…' : 'Upload dataset'}</Button>
          </>
        }
      >
        <form id="upload-form" onSubmit={submitUpload} className="space-y-4">
          <div
            className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-8 text-center transition ${dragOver ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/10' : 'border-slate-200 bg-slate-50/60 hover:border-brand-300 dark:border-slate-700 dark:bg-slate-950/40'}`}
            onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => { event.preventDefault(); setDragOver(false); chooseFile(event.dataTransfer.files?.[0]) }}
          >
            <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-white text-brand-600 shadow-sm dark:bg-slate-800 dark:text-brand-300"><CloudUpload className="h-5 w-5" /></div>
            {file ? (
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{file.name}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{(file.size / 1024).toFixed(1)} KB · ready to upload</p>
                <button type="button" onClick={() => { setFile(null); if (fileInputRef.current) fileInputRef.current.value = '' }} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-300"><X className="h-3.5 w-3.5" /> Remove file</button>
              </div>
            ) : (
              <>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Drag and drop your file here</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">or choose a file from your computer</p>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-secondary btn-sm mt-3">Browse files</button>
              </>
            )}
            <input ref={fileInputRef} type="file" accept=".csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(event) => chooseFile(event.target.files?.[0])} />
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">CSV: comma-separated with a header row. JSON: an array of records or <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{'{"data": [...]}'}</code>. The first worksheet is read from Excel files.</p>
          {uploadError ? <Callout tone="rose" title="Upload problem">{uploadError}</Callout> : null}
          <div>
            <label htmlFor="dataset-name" className="label">Dataset name</label>
            <input id="dataset-name" className="input" placeholder="e.g. Q4 house sales" value={meta.name} onChange={(event) => setMeta({ ...meta, name: event.target.value })} maxLength={140} />
          </div>
          <div>
            <label htmlFor="dataset-description" className="label">Description <span className="font-normal text-slate-400">(optional)</span></label>
            <textarea id="dataset-description" className="input min-h-[70px] resize-y" placeholder="What does this data describe? Where did it come from?" value={meta.description} onChange={(event) => setMeta({ ...meta, description: event.target.value })} maxLength={1000} />
          </div>
        </form>
      </Modal>

      {/* Manual entry modal */}
      <Modal
        open={manualOpen}
        onClose={() => !manualBusy && setManualOpen(false)}
        title="Enter data manually"
        subtitle="Type or paste rows as comma-separated text. The first row must contain column names."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setManualOpen(false)} disabled={manualBusy}>Cancel</Button>
            <Button type="submit" form="manual-form" loading={manualBusy} icon={Plus}>{manualBusy ? 'Saving…' : 'Save dataset'}</Button>
          </>
        }
      >
        <form id="manual-form" onSubmit={submitManual} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="manual-name" className="label">Dataset name</label>
              <input id="manual-name" className="input" placeholder="e.g. Small property sample" value={manual.name} onChange={(event) => setManual({ ...manual, name: event.target.value })} maxLength={140} />
            </div>
            <div>
              <label htmlFor="manual-desc" className="label">Description <span className="font-normal text-slate-400">(optional)</span></label>
              <input id="manual-desc" className="input" placeholder="Short note about the data" value={manual.description} onChange={(event) => setManual({ ...manual, description: event.target.value })} maxLength={1000} />
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="manual-text" className="label mb-0">Data (CSV text)</label>
              <button type="button" onClick={() => setManual({ ...manual, text: MANUAL_SAMPLE, name: manual.name || 'Property sample' })} className="text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">Load sample rows</button>
            </div>
            <textarea id="manual-text" className="input min-h-[170px] resize-y font-mono text-xs leading-relaxed" placeholder={'area_sqft,bedrooms,location,price\n1200,2,suburban,262000\n1650,3,urban,355000'} value={manual.text} onChange={(event) => setManual({ ...manual, text: event.target.value })} spellCheck={false} />
            <p className="hint">Use one row per record. Leave a value empty to mark it as missing. Numbers are detected automatically.</p>
          </div>

          {manualPreview?.error ? <Callout tone="amber" title="Check the table format">{manualPreview.error}</Callout> : null}
          {manualPreview && !manualPreview.error ? (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Preview</p>
                <Badge tone="indigo">{manualPreview.rows.length} rows × {manualPreview.headers.length} columns</Badge>
              </div>
              <div className="max-h-52 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800">
                    <tr>{manualPreview.headers.map((header) => <th key={header} className="whitespace-nowrap px-3 py-2 font-semibold text-slate-600 dark:text-slate-300">{header}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {manualPreview.rows.slice(0, 8).map((row, index) => (
                      <tr key={index}>{manualPreview.headers.map((header) => <td key={header} className="whitespace-nowrap px-3 py-2 text-slate-600 dark:text-slate-300">{row[header] === '' ? <span className="text-slate-300 dark:text-slate-600">—</span> : row[header]}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {manualPreview.rows.length > 8 ? <p className="mt-1.5 text-[11px] text-slate-400">Showing the first 8 of {manualPreview.rows.length} rows.</p> : null}
            </div>
          ) : null}
          {manualError ? <Callout tone="rose" title="Could not save the dataset">{manualError}</Callout> : null}
        </form>
      </Modal>

      {/* Delete confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete this dataset?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Keep dataset</Button>
            <Button variant="danger" loading={deleting} icon={Trash2} onClick={confirmDelete}>Delete dataset</Button>
          </>
        }
      >
        <Callout tone="amber" icon={AlertTriangle} title="This action cannot be undone">
          <strong>{deleteTarget?.name}</strong> and its uploaded file will be removed. Datasets used by a training run cannot be deleted until that run is deleted.
        </Callout>
      </Modal>
    </div>
  )
}
