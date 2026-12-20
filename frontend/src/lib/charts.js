import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  LogarithmicScale,
  PointElement,
  RadialLinearScale,
  Title,
  Tooltip,
} from 'chart.js'

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  LogarithmicScale,
  PointElement,
  RadialLinearScale,
  Title,
  Tooltip,
)

export const PALETTE = {
  indigo: '#6366f1',
  indigoDark: '#4f46e5',
  violet: '#8b5cf6',
  teal: '#14b8a6',
  tealDark: '#0d9488',
  sky: '#0ea5e9',
  amber: '#f59e0b',
  rose: '#f43f5e',
  emerald: '#10b981',
  slate: '#64748b',
  lightIndigo: 'rgba(99, 102, 241, 0.14)',
  lightTeal: 'rgba(20, 184, 166, 0.14)',
}

export const SERIES_COLORS = ['#6366f1', '#14b8a6', '#f59e0b', '#8b5cf6', '#0ea5e9', '#f43f5e', '#10b981', '#64748b', '#ec4899', '#84cc16']

export function chartColors(isDark) {
  return {
    text: isDark ? '#cbd5e1' : '#475569',
    muted: isDark ? '#94a3b8' : '#64748b',
    grid: isDark ? 'rgba(148, 163, 184, 0.13)' : 'rgba(100, 116, 139, 0.12)',
    tooltipBg: isDark ? '#1e293b' : '#0f172a',
    tooltipText: '#f8fafc',
    card: isDark ? '#0f172a' : '#ffffff',
  }
}

export function baseOptions(isDark, { legend = true, legendPosition = 'top' } = {}) {
  const c = chartColors(isDark)
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        display: legend,
        position: legendPosition,
        labels: {
          color: c.text,
          usePointStyle: true,
          pointStyle: 'circle',
          boxWidth: 7,
          boxHeight: 7,
          padding: 16,
          font: { size: 11, family: 'Inter', weight: '500' },
        },
      },
      tooltip: {
        backgroundColor: c.tooltipBg,
        titleColor: c.tooltipText,
        bodyColor: '#e2e8f0',
        padding: 11,
        cornerRadius: 9,
        boxPadding: 4,
        titleFont: { size: 12, weight: '600', family: 'Inter' },
        bodyFont: { size: 12, family: 'Inter' },
        displayColors: true,
        boxWidth: 8,
        boxHeight: 8,
        usePointStyle: true,
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { display: false },
        ticks: { color: c.muted, font: { size: 10.5, family: 'Inter' }, maxRotation: 35 },
      },
      y: {
        grid: { color: c.grid, drawTicks: false },
        border: { display: false },
        ticks: { color: c.muted, font: { size: 10.5, family: 'Inter' }, padding: 8 },
      },
    },
  }
}

export function axisTitle(text, isDark) {
  return { display: true, text, color: chartColors(isDark).muted, font: { size: 11, family: 'Inter', weight: '500' } }
}

export function gradientFill(ctx, colorTop, colorBottom = 'rgba(99,102,241,0.0)') {
  const chart = ctx.chart
  const { ctx: canvas, chartArea } = chart
  if (!chartArea) return colorTop
  const gradient = canvas.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
  gradient.addColorStop(0, colorTop)
  gradient.addColorStop(1, colorBottom)
  return gradient
}
