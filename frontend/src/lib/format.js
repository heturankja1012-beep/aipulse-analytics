export function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return number.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function formatCompact(value) {
  if (value === null || value === undefined) return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(number)
}

export function formatPercent(value, digits = 1, alreadyPercent = false) {
  if (value === null || value === undefined) return '—'
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return `${(alreadyPercent ? number : number * 100).toFixed(digits)}%`
}

export function formatDate(value, withTime = false) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const options = withTime
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' }
  return date.toLocaleDateString(undefined, options)
}

export function timeAgo(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000)
  if (seconds < 45) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return formatDate(value)
}

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return '—'
  const number = Number(bytes)
  if (!Number.isFinite(number)) return '—'
  if (number < 1024) return `${number} B`
  if (number < 1024 * 1024) return `${(number / 1024).toFixed(1)} KB`
  return `${(number / (1024 * 1024)).toFixed(2)} MB`
}

export function metricLabel(metric) {
  const labels = {
    r2: 'R² score',
    accuracy: 'Accuracy',
    precision: 'Precision',
    recall: 'Recall',
    f1: 'F1-score',
    roc_auc: 'ROC-AUC',
    mae: 'MAE',
    mse: 'MSE',
    rmse: 'RMSE',
    mape: 'MAPE (%)',
    cv_mean: 'CV mean',
  }
  return labels[metric] || titleCase(metric || '')
}

export function titleCase(text = '') {
  return String(text)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

export function formatFeatureValue(value, digits = 2) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return value.toLocaleString()
    return Number(value.toFixed(digits)).toLocaleString(undefined, { maximumFractionDigits: digits })
  }
  return String(value)
}

export function predictionDisplay(prediction) {
  if (Array.isArray(prediction)) return `${prediction.length.toLocaleString()} rows`
  if (!prediction || typeof prediction !== 'object') return '—'
  if (prediction.task_type === 'regression' || prediction.value !== undefined) {
    return formatNumber(prediction.value, 2)
  }
  return `${prediction.label ?? '—'}${prediction.confidence !== null && prediction.confidence !== undefined ? ` · ${formatPercent(prediction.confidence)}` : ''}`
}

export function classNames(...values) {
  return values.filter(Boolean).join(' ')
}

export function truncate(text, length = 48) {
  const value = String(text ?? '')
  return value.length > length ? `${value.slice(0, length - 1)}…` : value
}
