import { NavLink, Route, Routes } from 'react-router-dom'
import { BrainCircuit, Gauge, LineChart, Settings as SettingsIcon, Sprout, Droplets } from 'lucide-react'
import { api } from './api'
import { usePolling } from './usePolling'
import { Badge } from './ui'
import Dashboard from './pages/Dashboard'
import History from './pages/History'
import Insights from './pages/Insights'
import Pump from './pages/Pump'
import Settings from './pages/Settings'

const NAV = [
  { to: '/', label: 'Dashboard', icon: Gauge },
  { to: '/history', label: 'History', icon: LineChart },
  { to: '/insights', label: 'AI Insights', icon: BrainCircuit },
  { to: '/pump', label: 'Pump Control', icon: Droplets },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

function DeviceStatus() {
  const { data, error } = usePolling(api.latest, 5000)
  if (error) return <Badge color="red" dot>Backend offline</Badge>
  if (!data) return null
  return data.online
    ? <Badge color="green" dot="pulse">ESP32 online</Badge>
    : <Badge color="gray" dot>ESP32 offline</Badge>
}

function NavItem({ to, label, icon: Icon, compact }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-xl font-medium transition ${
          compact ? 'shrink-0 px-3 py-2 text-sm' : 'px-3 py-2.5 text-sm'
        } ${isActive ? 'bg-leaf-600 text-white' : 'text-leaf-100/80 hover:bg-white/10 hover:text-white'}`
      }
    >
      <Icon size={18} />
      {label}
    </NavLink>
  )
}

export default function App() {
  return (
    <div className="min-h-screen lg:flex">
      {/* Sidebar (desktop) */}
      <aside className="hidden w-64 shrink-0 flex-col bg-leaf-900 p-5 lg:flex">
        <div className="mb-8 flex items-center gap-2.5 px-1">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-leaf-500"><Sprout className="text-white" /></div>
          <div>
            <div className="font-bold leading-tight text-white">Smart Farming</div>
            <div className="text-xs text-leaf-100/60">AI Irrigation System</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV.map((n) => <NavItem key={n.to} {...n} />)}
        </nav>
        <div className="mt-auto px-1"><DeviceStatus /></div>
      </aside>

      {/* Top bar (mobile) */}
      <header className="bg-leaf-900 px-4 pt-4 pb-3 lg:hidden">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-white"><Sprout size={20} /> Smart Farming</div>
          <DeviceStatus />
        </div>
        <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
          {NAV.map((n) => <NavItem key={n.to} {...n} compact />)}
        </nav>
      </header>

      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-6xl">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/history" element={<History />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/pump" element={<Pump />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </div>
      </main>
    </div>
  )
}
