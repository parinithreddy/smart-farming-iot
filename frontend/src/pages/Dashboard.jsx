import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BrainCircuit, Droplet, Droplets, Power, Thermometer, TriangleAlert, Wind } from 'lucide-react'
import { api, fmtDuration, fmtTime } from '../api'
import { usePolling } from '../usePolling'
import { Badge, Button, Card, ErrorNote, PageHeader } from '../ui'

async function loadLive() {
  const [latest, pump] = await Promise.all([api.latest(), api.pump()])
  const rec = latest.reading ? await api.recommendation() : null
  return { latest, pump, rec }
}

function moistureLabel(v, s) {
  if (v < s.moisture_min) return { text: 'Dry', color: 'amber' }
  if (v > s.moisture_target + 15) return { text: 'Very wet', color: 'blue' }
  return { text: 'Good', color: 'green' }
}

function StatCard({ icon: Icon, color, label, value, unit, children }) {
  return (
    <div className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-sm font-medium text-gray-500">{label}</span>
        <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: `${color}1a`, color }}>
          <Icon size={18} />
        </span>
      </div>
      <div className="text-3xl font-bold tracking-tight text-gray-900">
        {value ?? '–'}<span className="ml-1 text-lg font-medium text-gray-400">{unit}</span>
      </div>
      <div className="mt-3 min-h-6">{children}</div>
    </div>
  )
}

function MoistureBar({ value, min, target }) {
  return (
    <div className="relative h-2 rounded-full bg-gray-100">
      <div className="absolute inset-y-0 left-0 rounded-full bg-water" style={{ width: `${Math.min(100, value)}%` }} />
      <div className="absolute -top-1 h-4 w-0.5 bg-amber-500" style={{ left: `${min}%` }} title={`Dry below ${min}%`} />
      <div className="absolute -top-1 h-4 w-0.5 bg-leaf-600" style={{ left: `${target}%` }} title={`Target ${target}%`} />
    </div>
  )
}

export default function Dashboard() {
  const live = usePolling(loadLive, 3000)
  const settings = usePolling(api.settings, 15000)
  const chart = usePolling(() => api.history('6h'), 30000)
  const faults = usePolling(() => api.anomalies(300), 10000)
  const recentFaults = (faults.data?.anomalies ?? []).filter((a) => Date.now() / 1000 - a.ts < 900)

  const r = live.data?.latest?.reading
  const pump = live.data?.pump
  const rec = live.data?.rec
  const s = settings.data ?? { moisture_min: 35, moisture_target: 60, mode: 'auto', crop: 'tomato' }
  const m = r && moistureLabel(r.soil_moisture, s)

  const togglePump = async () => {
    await api.setPump(pump?.pump === 'on' ? 'off' : 'on', 5)
    live.refresh()
  }

  return (
    <>
      <PageHeader
        title="Field Overview"
        subtitle={r ? `Last reading at ${fmtTime(r.ts)} · updates every 3 seconds` : 'Waiting for the first sensor reading…'}
      >
        <Badge color={s.mode === 'auto' ? 'green' : 'gray'}>{s.mode === 'auto' ? 'AI auto mode' : 'Manual mode'}</Badge>
      </PageHeader>
      <ErrorNote error={live.error} />
      {recentFaults.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="flex items-center gap-2">
            <TriangleAlert size={16} />
            {recentFaults.length} faulty sensor reading{recentFaults.length > 1 ? 's' : ''} in the last 15 minutes. Latest: {recentFaults[0].reason}.
            These were ignored for pump control.
          </span>
          <Link to="/insights" className="font-medium hover:underline">Details →</Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Droplet} color="#2b7fc4" label="Soil moisture" value={r?.soil_moisture} unit="%">
          {r && (
            <div className="space-y-2">
              <MoistureBar value={r.soil_moisture} min={s.moisture_min} target={s.moisture_target} />
              <Badge color={m.color}>{m.text}</Badge>
            </div>
          )}
        </StatCard>
        <StatCard icon={Thermometer} color="#e0802b" label="Temperature" value={r?.temperature} unit="°C">
          {r && <Badge color={r.temperature > 32 ? 'amber' : 'gray'}>{r.temperature > 32 ? 'Hot' : 'Normal'}</Badge>}
        </StatCard>
        <StatCard icon={Wind} color="#7a5cc4" label="Air humidity" value={r?.humidity} unit="%">
          {r && <Badge color={r.humidity < 40 ? 'amber' : 'gray'}>{r.humidity < 40 ? 'Dry air' : 'Normal'}</Badge>}
        </StatCard>
        <StatCard icon={Power} color={pump?.pump === 'on' ? '#2f8f4e' : '#6b7280'} label="Water pump"
          value={pump ? (pump.pump === 'on' ? 'ON' : 'OFF') : null}>
          {pump?.pump === 'on' && (
            <Badge color="green" dot="pulse">
              {pump.trigger === 'ai' ? 'Started by AI' : 'Manual'} · {fmtDuration(pump.seconds_left)} left
            </Badge>
          )}
        </StatCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="AI irrigation recommendation" icon={BrainCircuit} className="lg:col-span-1">
          {rec ? (
            <div>
              <div className={`rounded-xl p-4 ${rec.irrigate ? 'bg-blue-50' : 'bg-leaf-50'}`}>
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Irrigate now?</div>
                <div className={`mt-1 text-2xl font-bold ${rec.irrigate ? 'text-water' : 'text-leaf-700'}`}>
                  {rec.irrigate ? `Yes, for ${rec.duration_minutes} min` : 'No, not needed'}
                </div>
                <p className="mt-2 text-sm text-gray-600">{rec.reason}</p>
              </div>
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-gray-500">
                  <span>Confidence</span><span className="font-semibold">{Math.round(rec.confidence * 100)}%</span>
                </div>
                <div className="h-2 rounded-full bg-gray-100">
                  <div className="h-2 rounded-full bg-leaf-500" style={{ width: `${rec.confidence * 100}%` }} />
                </div>
              </div>
              <p className="mt-4 text-xs text-gray-400">
                Model: {rec.source === 'rules' ? 'rule-based (train the ML models to switch)' : rec.source}
                {' · '}<Link to="/insights" className="text-leaf-600 hover:underline">How it decides →</Link>
              </p>
            </div>
          ) : <p className="text-sm text-gray-500">No data yet.</p>}
        </Card>

        <Card
          title="Soil moisture – last 6 hours"
          icon={Droplets}
          className="lg:col-span-2"
          action={<Link to="/history" className="text-sm font-medium text-leaf-600 hover:underline">Full history →</Link>}
        >
          <div className="h-64">
            <ResponsiveContainer>
              <AreaChart data={chart.data?.data ?? []} margin={{ left: -20, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="moist" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2b7fc4" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#2b7fc4" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#eef0ec" vertical={false} />
                <XAxis dataKey="ts" tickFormatter={fmtTime} tick={{ fontSize: 12, fill: '#888' }} minTickGap={40} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#888' }} unit="%" />
                <Tooltip labelFormatter={fmtTime} formatter={(v) => [`${v}%`, 'Soil moisture']} />
                <ReferenceLine y={s.moisture_min} stroke="#e0a02b" strokeDasharray="4 4" label={{ value: 'Dry', fontSize: 11, fill: '#c08020', position: 'insideTopLeft' }} />
                <ReferenceLine y={s.moisture_target} stroke="#2f8f4e" strokeDasharray="4 4" label={{ value: 'Target', fontSize: 11, fill: '#2f8f4e', position: 'insideTopLeft' }} />
                <Area type="monotone" dataKey="soil_moisture" stroke="#2b7fc4" strokeWidth={2} fill="url(#moist)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-black/5 bg-white p-4 shadow-sm">
        <span className="text-sm text-gray-600">Quick control:</span>
        <Button variant={pump?.pump === 'on' ? 'danger' : 'primary'} onClick={togglePump} disabled={!pump}>
          <Power size={16} /> {pump?.pump === 'on' ? 'Stop pump' : 'Run pump 5 min'}
        </Button>
        <Link to="/pump" className="text-sm font-medium text-leaf-600 hover:underline">More pump options →</Link>
      </div>
    </>
  )
}
