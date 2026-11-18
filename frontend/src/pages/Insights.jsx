import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { BarChart3, BrainCircuit, Database, LineChart as LineIcon, ShieldAlert, Table, Trophy } from 'lucide-react'
import { api, fmtDateTime, fmtTime } from '../api'
import { usePolling } from '../usePolling'
import { Badge, Card, ErrorNote, PageHeader } from '../ui'

const FEATURE_LABELS = {
  soil_moisture: 'Soil moisture',
  temperature: 'Temperature',
  humidity: 'Humidity',
  vpd: 'Vapour pressure deficit',
  hour_sin: 'Time of day (sin)',
  hour_cos: 'Time of day (cos)',
  moisture_min: 'Crop dry threshold',
}

const pct = (v) => `${(v * 100).toFixed(1)}%`

function LivePrediction({ rec, forecast }) {
  const p = rec?.dry_probability
  const data = forecast ? [{ hours: 0, ts: forecast.now.ts, soil_moisture: forecast.now.soil_moisture }, ...forecast.points] : []
  return (
    <Card title="Live prediction" icon={BrainCircuit}>
      <div className="grid gap-6 md:grid-cols-[220px_1fr]">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Chance soil gets dry in 3 h</div>
          <div className={`mt-1 text-4xl font-bold ${p >= 0.5 ? 'text-water' : 'text-leaf-700'}`}>
            {p != null ? `${Math.round(p * 100)}%` : '–'}
          </div>
          <div className="mt-2 h-2 rounded-full bg-gray-100">
            <div className={`h-2 rounded-full ${p >= 0.5 ? 'bg-water' : 'bg-leaf-500'}`} style={{ width: `${(p ?? 0) * 100}%` }} />
          </div>
          <p className="mt-3 text-sm text-gray-600">{rec?.reason}</p>
          {forecast && (
            <p className="mt-3 text-sm">
              {forecast.dry_in_hours
                ? <Badge color="amber">Dry in about {forecast.dry_in_hours} h without watering</Badge>
                : <Badge color="green">Stays above {forecast.moisture_min}% for 6 h</Badge>}
            </p>
          )}
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Soil moisture forecast (no watering)</div>
          <div className="h-52">
            <ResponsiveContainer>
              <LineChart data={data} margin={{ left: -20, right: 12, top: 8 }}>
                <CartesianGrid stroke="#eef0ec" vertical={false} />
                <XAxis dataKey="hours" tickFormatter={(h) => (h === 0 ? 'now' : `+${h}h`)} tick={{ fontSize: 12, fill: '#888' }} />
                <YAxis domain={[(min) => Math.max(0, Math.floor(min - 8)), (max) => Math.min(100, Math.ceil(max + 5))]}
                  unit="%" tick={{ fontSize: 12, fill: '#888' }} />
                <Tooltip labelFormatter={(h, pl) => (pl?.[0] ? fmtTime(pl[0].payload.ts) : h)}
                  formatter={(v) => [`${v}%`, 'Predicted moisture']} />
                {forecast && <ReferenceLine y={forecast.moisture_min} stroke="#e0a02b" strokeDasharray="4 4"
                  label={{ value: 'Dry', fontSize: 11, fill: '#c08020', position: 'insideBottomLeft' }} />}
                <Line type="monotone" dataKey="soil_moisture" stroke="#2b7fc4" strokeWidth={2.5}
                  strokeDasharray="6 3" dot={{ r: 3 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </Card>
  )
}

function ModelComparison({ clf }) {
  const chart = clf.models.map((m) => ({ name: m.name.replace(' (MLP)', '').replace(' (RBF)', ''), f1: m.f1, full: m.name }))
  return (
    <Card title="Model comparison (test set)" icon={Table}>
      <div className="-mx-5 overflow-x-auto">
        <table className="w-full min-w-[620px] text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-400">
              {['Model', 'Accuracy', 'Precision', 'Recall', 'F1', 'ROC-AUC', 'Train time'].map((h) => (
                <th key={h} className="px-5 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {clf.models.map((m) => {
              const best = m.name === clf.best
              return (
                <tr key={m.name} className={`border-b border-gray-50 last:border-0 ${best ? 'bg-leaf-50' : ''}`}>
                  <td className="px-5 py-2.5 font-medium whitespace-nowrap">
                    {m.name} {best && <Badge color="green"><Trophy size={12} /> Selected</Badge>}
                  </td>
                  <td className="px-5 py-2.5">{pct(m.accuracy)}</td>
                  <td className="px-5 py-2.5">{pct(m.precision)}</td>
                  <td className="px-5 py-2.5">{pct(m.recall)}</td>
                  <td className="px-5 py-2.5 font-semibold">{pct(m.f1)}</td>
                  <td className="px-5 py-2.5">{m.roc_auc.toFixed(3)}</td>
                  <td className="px-5 py-2.5 text-gray-500">{m.train_seconds}s</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-4 h-48">
        <ResponsiveContainer>
          <BarChart data={chart} margin={{ left: -20, right: 8 }}>
            <CartesianGrid stroke="#eef0ec" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#666' }} interval={0} />
            <YAxis domain={[0.8, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 12, fill: '#888' }} />
            <Tooltip formatter={(v) => [pct(v), 'F1 score']} labelFormatter={(_, pl) => pl?.[0]?.payload.full} />
            <Bar dataKey="f1" radius={[6, 6, 0, 0]} isAnimationActive={false}>
              {chart.map((c) => <Cell key={c.full} fill={c.full === clf.best ? '#2f8f4e' : '#b9d9c2'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-gray-400">
        Selected by F1 score, which balances missed irrigations (recall) against unnecessary ones (precision).
      </p>
    </Card>
  )
}

function ConfusionMatrix({ cm, best }) {
  const cell = (v, label, good) => (
    <div className={`rounded-xl p-4 text-center ${good ? 'bg-leaf-50 text-leaf-700' : 'bg-red-50 text-red-700'}`}>
      <div className="text-2xl font-bold">{v.toLocaleString()}</div>
      <div className="text-xs">{label}</div>
    </div>
  )
  return (
    <Card title={`Confusion matrix – ${best}`} icon={Table}>
      <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 text-sm">
        <div />
        <div className="text-center text-xs font-medium text-gray-500">Predicted: wait</div>
        <div className="text-center text-xs font-medium text-gray-500">Predicted: irrigate</div>
        <div className="pr-2 text-right text-xs font-medium text-gray-500">Actual:<br />stays moist</div>
        {cell(cm.tn, 'correct wait', true)}
        {cell(cm.fp, 'unneeded watering', false)}
        <div className="pr-2 text-right text-xs font-medium text-gray-500">Actual:<br />gets dry</div>
        {cell(cm.fn, 'missed irrigation', false)}
        {cell(cm.tp, 'correct irrigate', true)}
      </div>
    </Card>
  )
}

function FeatureImportance({ items }) {
  const data = items.map((i) => ({ ...i, label: FEATURE_LABELS[i.feature] ?? i.feature }))
  return (
    <Card title="Feature importance" icon={BarChart3}>
      <div className="h-64">
        <ResponsiveContainer>
          <BarChart data={data} layout="vertical" margin={{ left: 40, right: 16 }}>
            <CartesianGrid stroke="#eef0ec" horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 12, fill: '#888' }} />
            <YAxis type="category" dataKey="label" width={130} tick={{ fontSize: 12, fill: '#555' }} />
            <Tooltip formatter={(v) => [v.toFixed(3), 'Drop in F1 when shuffled']} />
            <Bar dataKey="importance" fill="#2b7fc4" radius={[0, 6, 6, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-gray-400">
        Permutation importance: how much the F1 score drops when that feature's values are shuffled.
      </p>
    </Card>
  )
}

function ForecastAccuracy({ fc }) {
  const data = fc.horizons.map((h) => ({ ...h, label: `+${h.hours}h` }))
  return (
    <Card title="Forecast accuracy" icon={LineIcon}>
      <div className="h-56">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ left: -20, right: 8 }}>
            <CartesianGrid stroke="#eef0ec" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#888' }} />
            <YAxis unit="%" tick={{ fontSize: 12, fill: '#888' }} />
            <Tooltip formatter={(v, n) => [`${v}%`, n]} />
            <Legend />
            <Bar dataKey="mae" name="Random Forest error" fill="#2f8f4e" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="baseline_mae" name="'No change' guess error" fill="#d6dbd3" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-gray-400">
        Mean absolute error in soil moisture % on test days. At 6 hours ahead the model is off by
        about {fc.horizons.at(-1).mae}%, versus {fc.horizons.at(-1).baseline_mae}% for assuming nothing changes.
      </p>
    </Card>
  )
}

function Anomalies({ metrics, live }) {
  const list = live?.anomalies ?? []
  return (
    <Card title="Sensor fault detection" icon={ShieldAlert}>
      <p className="text-sm text-gray-600">{metrics.method}</p>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[['Precision', metrics.precision], ['Recall', metrics.recall], ['F1', metrics.f1]].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-gray-50 p-3">
            <div className="text-lg font-bold">{pct(v)}</div>
            <div className="text-xs text-gray-500">{k}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
        Recent faulty readings ({list.length} in last {live?.checked ?? 0})
      </div>
      <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
        {list.slice(0, 20).map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm">
            <span className="text-red-700">{a.reason}</span>
            <span className="shrink-0 text-xs text-gray-500">{fmtDateTime(a.ts)}</span>
          </li>
        ))}
        {list.length === 0 && <li className="text-sm text-gray-400">No faulty readings. Sensors look healthy.</li>}
      </ul>
    </Card>
  )
}

export default function Insights() {
  const metrics = usePolling(api.metrics, 60000)
  const rec = usePolling(api.recommendation, 5000)
  const forecast = usePolling(api.forecast, 10000)
  const anomalies = usePolling(() => api.anomalies(500), 15000)
  const m = metrics.data

  if (metrics.error) {
    return (
      <>
        <PageHeader title="AI Insights" />
        <ErrorNote error={metrics.error} />
        <p className="text-sm text-gray-600">
          Train the models first: <code>backend\.venv\Scripts\python ml\make_dataset.py</code> then{' '}
          <code>backend\.venv\Scripts\python ml\train.py</code>.
        </p>
      </>
    )
  }
  if (!m) return <PageHeader title="AI Insights" subtitle="Loading…" />

  return (
    <>
      <PageHeader title="AI Insights" subtitle="How the machine learning models make their decisions">
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <Database size={14} /> {m.dataset.readings.toLocaleString()} readings · {m.dataset.days} days · trained {m.trained_at.replace('T', ' ')}
        </div>
      </PageHeader>

      <div className="space-y-4">
        <LivePrediction rec={rec.data} forecast={forecast.data} />
        <ModelComparison clf={m.classifier} />
        <div className="grid gap-4 lg:grid-cols-2">
          <FeatureImportance items={m.classifier.feature_importance} />
          <ConfusionMatrix cm={m.classifier.confusion_matrix} best={m.classifier.best} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <ForecastAccuracy fc={m.forecast} />
          <Anomalies metrics={m.anomaly} live={anomalies.data} />
        </div>
        <p className="text-xs text-gray-400">
          Target: {m.classifier.target}. {m.dataset.split}. Readings every {m.dataset.interval_minutes} minutes.
        </p>
      </div>
    </>
  )
}
