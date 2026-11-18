import { useEffect, useState } from 'react'
import { Check, Sprout } from 'lucide-react'
import { api, CROPS } from '../api'
import { usePolling } from '../usePolling'
import { Button, Card, ErrorNote, PageHeader } from '../ui'

function Slider({ label, hint, value, onChange }) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-sm">
        <span className="font-medium text-gray-700">{label}</span>
        <span className="font-semibold text-leaf-700">{value}%</span>
      </div>
      <input type="range" min={5} max={95} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-leaf-600" />
      <p className="text-xs text-gray-400">{hint}</p>
    </label>
  )
}

export default function Settings() {
  const { data, error, refresh } = usePolling(api.settings, 0)
  const [form, setForm] = useState(null)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState(null)

  useEffect(() => { if (data && !form) setForm(data) }, [data, form])
  if (!form) return <><PageHeader title="Settings" /><ErrorNote error={error} /></>

  const pickCrop = (crop) => {
    const c = CROPS[crop]
    setForm({ ...form, crop, ...(c && { moisture_min: c.moisture_min, moisture_target: c.moisture_target }) })
    setSaved(false)
  }
  const update = (patch) => { setForm({ ...form, ...patch }); setSaved(false) }

  const save = async () => {
    setSaveError(null)
    if (form.moisture_target <= form.moisture_min) {
      setSaveError('Target moisture must be higher than the dry threshold.')
      return
    }
    try {
      await api.saveSettings({ crop: form.crop, moisture_min: form.moisture_min, moisture_target: form.moisture_target })
      setSaved(true)
      refresh()
    } catch (e) { setSaveError(e.message) }
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Crop and moisture thresholds used by the irrigation recommendation" />
      <ErrorNote error={error} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Crop" icon={Sprout}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Object.entries(CROPS).map(([key, c]) => (
              <button
                key={key}
                onClick={() => pickCrop(key)}
                className={`rounded-xl border-2 px-3 py-3 text-left text-sm transition ${
                  form.crop === key ? 'border-leaf-500 bg-leaf-50' : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="font-semibold text-gray-900">{c.label}</div>
                <div className="text-xs text-gray-500">{c.moisture_min}–{c.moisture_target}%</div>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-gray-400">Picking a crop fills in suggested thresholds. You can still adjust them.</p>
        </Card>

        <Card title="Moisture thresholds">
          <div className="space-y-6">
            <Slider label="Dry threshold" hint="Below this, the soil counts as dry and irrigation is recommended."
              value={form.moisture_min} onChange={(v) => update({ moisture_min: v })} />
            <Slider label="Target moisture" hint="Automatic irrigation stops once the soil reaches this level."
              value={form.moisture_target} onChange={(v) => update({ moisture_target: v })} />
          </div>
          {saveError && <p className="mt-4 text-sm text-red-600">{saveError}</p>}
          <div className="mt-6 flex items-center gap-3">
            <Button onClick={save}>Save settings</Button>
            {saved && <span className="flex items-center gap-1 text-sm text-leaf-600"><Check size={16} /> Saved</span>}
          </div>
        </Card>
      </div>
    </>
  )
}
