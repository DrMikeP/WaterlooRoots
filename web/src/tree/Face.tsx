import type { GraphPerson } from '../graph/types'

const hue = (s: string) => {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}
const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

/** A person's initials in a coloured circle (photos arrive with profiles). */
export function Face({ person, ring }: { person: GraphPerson; ring?: boolean }) {
  return (
    <span className={`face${ring ? ' ringed' : ''}`} style={{ background: `hsl(${hue(person.id)} 36% 36%)` }} title={person.name} aria-hidden="true">
      {initials(person.name)}
    </span>
  )
}

export function PersonChip({ person, onOpen }: { person: GraphPerson; onOpen: (id: string) => void }) {
  return (
    <button type="button" className="chip" onClick={() => onOpen(person.id)}>
      <Face person={person} /> {person.name}
    </button>
  )
}
