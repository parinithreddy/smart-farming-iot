// Small wrapper around the FastAPI backend (proxied at /api by Vite).

async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* not json */ }
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
  }
  return res.json()
}

export const api = {
  latest: () => request('/readings/latest'),
  history: (range = '24h') => request(`/readings?range=${range}`),
  csvUrl: (range = '7d') => `/api/readings/export.csv?range=${range}`,
  recommendation: () => request('/recommendation'),
  pump: () => request('/pump'),
  setPump: (action, duration_minutes) =>
    request('/pump', { method: 'POST', body: JSON.stringify({ action, duration_minutes }) }),
  pumpLog: (limit = 50) => request(`/pump/log?limit=${limit}`),
  metrics: () => request('/model/metrics'),
  forecast: () => request('/forecast'),
  anomalies: (limit = 500) => request(`/anomalies?limit=${limit}`),
  settings: () => request('/settings'),
  saveSettings: (body) => request('/settings', { method: 'PUT', body: JSON.stringify(body) }),
}

export const CROPS = {
  tomato: { label: 'Tomato', moisture_min: 35, moisture_target: 60 },
  chilli: { label: 'Chilli', moisture_min: 35, moisture_target: 60 },
  maize: { label: 'Maize', moisture_min: 30, moisture_target: 60 },
  wheat: { label: 'Wheat', moisture_min: 30, moisture_target: 55 },
  rice: { label: 'Rice (paddy)', moisture_min: 60, moisture_target: 85 },
  vegetables: { label: 'Leafy vegetables', moisture_min: 40, moisture_target: 65 },
}

export const fmtTime = (ts) =>
  new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export const fmtDateTime = (ts) =>
  new Date(ts * 1000).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

export const fmtDuration = (s) => {
  s = Math.round(s)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return s % 60 ? `${m}m ${s % 60}s` : `${m}m`
}
