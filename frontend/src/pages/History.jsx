import { useState } from 'react'
import {
  Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { Download, Droplet, Thermometer } from 'lucide-react'
import { api, fmtDateTime, fmtTime } from '../api'
import { usePolling } from '../usePolling'
import { Card, ErrorNote, PageHeader, Segmented } from '../ui'

const RANGES = [
  { value: '1h', label: '1 hour' },
  { value: '6h', label: '6 hours' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
]

function stats(rows, key) {
  if (!rows.length) return null
  const vals = rows.map((r) => r[key])
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length
  return { avg: avg.toFixed(1), min: Math.min(...vals).toFixed(1), max: Math.max(...vals).toFixed(1) }
}

function StatRow({ label, unit, color, s }) {
  return (
    <div className="rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} /> {label}
      </div>
      {s ? (
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          {['avg', 'min', 'max'].map((k) => (
            <div key={k}>
              <div className="text-lg font-bold text-gray-900">{s[k]}{unit}</div>
              <div className="text-xs uppercase tracking-wide text-gray-400">{k}</div>
            </div>
          ))}
        </div>
      ) : <div className="mt-2 text-sm text-gray-400">No data</div>}
    </div>
  )
}

export default function History() {
  const [range, setRange] = useState('24h')
  const { data, error } = usePolling(() => api.history(range), 30000, [range])
  const settings = usePolling(api.settings, 0)
  const rows = data?.data ?? []
  const long = range === '7d' || range === '30d'
  const tick = long ? (ts) => new Date(ts * 1000).toLocaleDateString([], { day: '2-digit', month: 'short' }) : fmtTime
  const s = settings.data ?? { moisture_min: 35, moisture_target: 60 }

  return (
    <>
      <PageHeader title="History & Analytics" subtitle="Sensor trends over time, averaged for readability">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented options={RANGES} value={range} onChange={setRange} />
          <a
            href={api.csvUrl(range)}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            <Download size={16} /> CSV
          </a>
        </div>
      </PageHeader>
      <ErrorNote error={error} />

      <div className="mb-4 grid gap-4 md:grid-cols-3">
        <StatRow label="Soil moisture" unit="%" color="#2b7fc4" s={stats(rows, 'soil_moisture')} />
        <StatRow label="Temperature" unit="°C" color="#e0802b" s={stats(rows, 'temperature')} />
        <StatRow label="Humidity" unit="%" color="#7a5cc4" s={stats(rows, 'humidity')} />
      </div>

      <Card title="Soil moisture" icon={Droplet} className="mb-4">
        <div className="h-72">
          <ResponsiveContainer>
            <AreaChart data={rows} margin={{ left: -20, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="hm" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2b7fc4" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="#2b7fc4" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#eef0ec" vertical={false} />
              <XAxis dataKey="ts" tickFormatter={tick} tick={{ fontSize: 12, fill: '#888' }} minTickGap={40} />
              <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: '#888' }} />
              <Tooltip labelFormatter={fmtDateTime} formatter={(v) => [`${v}%`, 'Soil moisture']} />
              <ReferenceLine y={s.moisture_min} stroke="#e0a02b" strokeDasharray="4 4" />
              <ReferenceLine y={s.moisture_target} stroke="#2f8f4e" strokeDasharray="4 4" />
              <Area type="monotone" dataKey="soil_moisture" stroke="#2b7fc4" strokeWidth={2} fill="url(#hm)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-xs text-gray-400">
          Dashed lines: orange = dry threshold ({s.moisture_min}%), green = target ({s.moisture_target}%). Sharp rises are irrigation runs.
        </p>
      </Card>

      <Card title="Temperature & humidity" icon={Thermometer}>
        <div className="h-72">
          <ResponsiveContainer>
            <LineChart data={rows} margin={{ left: -20, right: -20, top: 8 }}>
              <CartesianGrid stroke="#eef0ec" vertical={false} />
              <XAxis dataKey="ts" tickFormatter={tick} tick={{ fontSize: 12, fill: '#888' }} minTickGap={40} />
              <YAxis yAxisId="t" unit="°" tick={{ fontSize: 12, fill: '#888' }} domain={['dataMin - 2', 'dataMax + 2']} />
              <YAxis yAxisId="h" orientation="right" unit="%" tick={{ fontSize: 12, fill: '#888' }} domain={[0, 100]} />
              <Tooltip labelFormatter={fmtDateTime} />
              <Legend />
              <Line yAxisId="t" type="monotone" dataKey="temperature" name="Temperature (°C)" stroke="#e0802b" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line yAxisId="h" type="monotone" dataKey="humidity" name="Humidity (%)" stroke="#7a5cc4" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </>
  )
}
