import { useState } from 'react'
import { BrainCircuit, Hand, History as HistoryIcon, Power } from 'lucide-react'
import { api, fmtDateTime, fmtDuration } from '../api'
import { usePolling } from '../usePolling'
import { Badge, Button, Card, ErrorNote, PageHeader } from '../ui'

const DURATIONS = [1, 2, 5, 10, 15]

export default function Pump() {
  const pump = usePolling(api.pump, 2000)
  const log = usePolling(() => api.pumpLog(30), 5000)
  const settings = usePolling(api.settings, 0)
  const [duration, setDuration] = useState(5)
  const [busy, setBusy] = useState(false)

  const on = pump.data?.pump === 'on'
  const mode = settings.data?.mode ?? 'auto'

  const act = async (fn) => {
    setBusy(true)
    try { await fn() } finally {
      setBusy(false)
      pump.refresh(); log.refresh(); settings.refresh()
    }
  }

  return (
    <>
      <PageHeader title="Pump Control" subtitle="Let the AI water automatically, or control the pump yourself" />
      <ErrorNote error={pump.error} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Control mode" icon={BrainCircuit}>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { value: 'auto', icon: BrainCircuit, title: 'AI automatic', text: 'The pump starts when the AI recommends irrigation and stops at the target moisture.' },
              { value: 'manual', icon: Hand, title: 'Manual', text: 'The AI only advises. The pump runs only when you start it.' },
            ].map((o) => (
              <button
                key={o.value}
                disabled={busy}
                onClick={() => act(() => api.saveSettings({ mode: o.value }))}
                className={`rounded-xl border-2 p-4 text-left transition ${
                  mode === o.value ? 'border-leaf-500 bg-leaf-50' : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-gray-900">
                  <o.icon size={18} className="text-leaf-600" /> {o.title}
                  {mode === o.value && <Badge color="green">Active</Badge>}
                </div>
                <p className="mt-1.5 text-sm text-gray-500">{o.text}</p>
              </button>
            ))}
          </div>
        </Card>

        <Card title="Pump" icon={Power}>
          <div className="flex items-center gap-4">
            <div className={`grid h-20 w-20 shrink-0 place-items-center rounded-full ${on ? 'bg-leaf-500 text-white shadow-lg shadow-leaf-500/30' : 'bg-gray-100 text-gray-400'}`}>
              <Power size={32} className={on ? 'animate-pulse' : ''} />
            </div>
            <div>
              <div className="text-2xl font-bold">{on ? 'Running' : 'Stopped'}</div>
              {on && (
                <div className="text-sm text-gray-500">
                  {pump.data.trigger === 'ai' ? 'Started by AI' : 'Started manually'} · {fmtDuration(pump.data.seconds_left)} left
                </div>
              )}
            </div>
          </div>

          <div className="mt-5">
            <div className="mb-2 text-sm font-medium text-gray-600">Run for</div>
            <div className="flex flex-wrap gap-2">
              {DURATIONS.map((d) => (
                <button
                  key={d}
                  onClick={() => setDuration(d)}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                    duration === d ? 'border-leaf-500 bg-leaf-50 text-leaf-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {d} min
                </button>
              ))}
            </div>
          </div>
          <div className="mt-5 flex gap-3">
            <Button disabled={busy} onClick={() => act(() => api.setPump('on', duration))}>
              <Power size={16} /> {on ? `Restart for ${duration} min` : `Start for ${duration} min`}
            </Button>
            <Button variant="danger" disabled={busy || !on} onClick={() => act(() => api.setPump('off'))}>Stop</Button>
          </div>
        </Card>
      </div>

      <Card title="Irrigation log" icon={HistoryIcon} className="mt-4">
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-400">
                <th className="px-5 py-2 font-medium">Started</th>
                <th className="px-5 py-2 font-medium">Duration</th>
                <th className="px-5 py-2 font-medium">Triggered by</th>
                <th className="px-5 py-2 font-medium">Reason</th>
              </tr>
            </thead>
            <tbody>
              {(log.data ?? []).map((e) => (
                <tr key={e.id} className="border-b border-gray-50 last:border-0">
                  <td className="px-5 py-2.5 whitespace-nowrap">{fmtDateTime(e.ts_start)}</td>
                  <td className="px-5 py-2.5 whitespace-nowrap">
                    {fmtDuration(e.duration_seconds)} {e.running && <Badge color="green" dot="pulse">running</Badge>}
                  </td>
                  <td className="px-5 py-2.5">
                    {e.trigger === 'ai' ? <Badge color="blue">AI</Badge> : <Badge color="gray">Manual</Badge>}
                  </td>
                  <td className="px-5 py-2.5 text-gray-500">{e.reason}</td>
                </tr>
              ))}
              {log.data?.length === 0 && (
                <tr><td colSpan={4} className="px-5 py-6 text-center text-gray-400">No irrigation yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}
