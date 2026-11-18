// Small shared UI pieces.

export function Card({ title, icon: Icon, action, className = '', children }) {
  return (
    <section className={`rounded-2xl border border-black/5 bg-white p-5 shadow-sm ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-700">
            {Icon && <Icon size={16} className="text-leaf-600" />}
            {title}
          </h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-leaf-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {children}
    </div>
  )
}

const BADGE = {
  green: 'bg-leaf-100 text-leaf-700',
  red: 'bg-red-100 text-red-700',
  blue: 'bg-blue-100 text-blue-700',
  gray: 'bg-gray-100 text-gray-600',
  amber: 'bg-amber-100 text-amber-700',
}

export function Badge({ color = 'gray', dot, children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${BADGE[color]}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full bg-current ${dot === 'pulse' ? 'animate-pulse' : ''}`} />}
      {children}
    </span>
  )
}

const BTN = {
  primary: 'bg-leaf-600 text-white hover:bg-leaf-700',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  ghost: 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50',
}

export function Button({ variant = 'primary', className = '', ...props }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${BTN[variant]} ${className}`}
      {...props}
    />
  )
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
            value === o.value ? 'bg-leaf-600 text-white' : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function ErrorNote({ error }) {
  if (!error) return null
  return (
    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      Can't reach the backend ({error}). Is it running on port 8000?
    </div>
  )
}
