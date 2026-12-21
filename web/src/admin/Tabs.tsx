import type { ReactNode } from 'react'

/** A row of tabs inside a page. The caller keeps which one is open. */
export default function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; badge?: number }[]; value: T; onChange: (id: T) => void }): ReactNode {
  return (
    <div className="admin-tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} className={value === t.id ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}
          {!!t.badge && <span className="badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  )
}
