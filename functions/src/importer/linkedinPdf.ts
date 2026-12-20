/**
 * Parser for the PDF that LinkedIn produces with "More → Save to PDF".
 *
 * The layout is stable and typographic: font size tells us what each line is.
 *   26    the person's name
 *   15.8  right-column section headings (Summary, Experience, Education, ...)
 *   13    left-sidebar headings (Contact, Top Skills, Languages, ...)
 *   12    headline + location (above the first section), company names (in Experience)
 *   11.5  job titles
 *   10.5  dates, locations, descriptions, tenure ("8 years 3 months")
 *   9     "Page N of M" footer
 * We rely on those sizes (with a small tolerance) rather than on line order alone.
 */

export interface TextItem {
  page: number
  x: number
  y: number
  size: number
  str: string
}

export interface YearMonth {
  year: number
  month?: number // 1-12
}

export type RoleKind = 'founder' | 'employee' | 'board' | 'advisor' | 'investor'

export interface ParsedRole {
  company: string
  title: string
  kind: RoleKind
  start?: YearMonth
  end?: YearMonth // undefined + current=true means "Present"
  current: boolean
  location?: string
  description?: string
}

export interface ParsedEducation {
  school: string
  /** Degree and field, e.g. "BASc, Systems Design Engineering". */
  degree?: string
  startYear?: number
  endYear?: number
}

export interface ParsedProfile {
  name: string
  headline?: string
  location?: string
  linkedinUrl?: string
  /** Contact email shown in the sidebar, if the person published one. Treat as private. */
  email?: string
  roles: ParsedRole[]
  education: ParsedEducation[]
  warnings: string[]
}

const SIZE = { name: 26, section: 15.8, sidebarHeading: 13, company: 12, title: 11.5, body: 10.5, footer: 9 }
const near = (a: number, b: number) => Math.abs(a - b) < 0.3
const RIGHT_COLUMN_X = 180

interface Line {
  page: number
  x: number
  y: number
  size: number
  text: string
}

/** Merge items that sit on the same baseline in the same column into lines, in reading order. */
export function toLines(items: TextItem[]): Line[] {
  const sorted = items
    .filter((i) => i.str.trim() !== '')
    .sort((a, b) => a.page - b.page || colOf(a) - colOf(b) || b.y - a.y || a.x - b.x)
  const lines: Line[] = []
  for (const it of sorted) {
    const last = lines[lines.length - 1]
    if (last && last.page === it.page && colOf(last) === colOf(it) && Math.abs(last.y - it.y) < 2) {
      last.text = `${last.text} ${it.str.trim()}`.replace(/\s+/g, ' ')
    } else {
      lines.push({ page: it.page, x: it.x, y: it.y, size: it.size, text: it.str.trim() })
    }
  }
  return lines.filter((l) => !(near(l.size, SIZE.footer) && /^Page \d+ of \d+$/.test(l.text)))
}
const colOf = (i: { x: number }) => (i.x >= RIGHT_COLUMN_X ? 1 : 0)

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const DATE_PART = `(?:(${MONTHS.join('|')})\\s+)?(\\d{4})`
const DATE_RANGE = new RegExp(`^${DATE_PART}\\s*-\\s*(?:${DATE_PART}|(Present))(?:\\s*\\(.*\\))?$`, 'i')
const TENURE = /^(\d+ years?)?\s*(\d+ months?)?$/i

function parseYM(month: string | undefined, year: string | undefined): YearMonth | undefined {
  if (!year) return undefined
  const m = month ? MONTHS.indexOf(month.toLowerCase()) + 1 : undefined
  return m ? { year: Number(year), month: m } : { year: Number(year) }
}

export function classifyTitle(title: string): RoleKind {
  const t = title.toLowerCase()
  if (/\bco-?\s?founder\b|\bfounder\b/.test(t)) return 'founder'
  if (/\bboard\b|\bpast chair\b|^chair(man|person)?$/.test(t)) return 'board'
  if (/\badvis(or|er|ory)\b|\bmentor\b|\binvestment committee\b/.test(t)) return 'advisor'
  if (/\b(angel )?investor\b/.test(t)) return 'investor'
  return 'employee'
}

/** Join wrapped lines of the same size that are vertically adjacent (e.g. a long company name). */
function takeWrapped(lines: Line[], i: number, size: number): [string, number] {
  let text = lines[i].text
  let j = i + 1
  while (j < lines.length && near(lines[j].size, size) && lines[j].page === lines[j - 1].page && lines[j - 1].y - lines[j].y < 16) {
    text = `${text} ${lines[j].text}`
    j++
  }
  return [text, j]
}

export function parseLinkedInProfile(items: TextItem[]): ParsedProfile {
  const lines = toLines(items)
  const warnings: string[] = []
  const left = lines.filter((l) => colOf(l) === 0)
  const right = lines.filter((l) => colOf(l) === 1)

  // --- Sidebar: LinkedIn URL and email under "Contact"
  let linkedinUrl: string | undefined
  let email: string | undefined
  const contactStart = left.findIndex((l) => near(l.size, SIZE.sidebarHeading) && /^contact$/i.test(l.text))
  if (contactStart >= 0) {
    let buf = ''
    for (let i = contactStart + 1; i < left.length && !near(left[i].size, SIZE.sidebarHeading); i++) {
      const t = left[i].text
      if (!email && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t)) email = t
      if (/linkedin\.com\/in\//i.test(t) || buf) {
        buf += t.replace(/\s*\(LinkedIn\)\s*$/i, '')
        if (/\(LinkedIn\)/i.test(t)) break
      }
    }
    const m = buf.match(/linkedin\.com\/in\/([A-Za-z0-9\-_%]+)/i)
    if (m) linkedinUrl = `https://www.linkedin.com/in/${m[1].toLowerCase()}`
  }
  if (!linkedinUrl) warnings.push('No LinkedIn profile URL found in the Contact section')

  // --- Header: name, headline, location
  const nameIdx = right.findIndex((l) => near(l.size, SIZE.name))
  if (nameIdx < 0) throw new Error('This does not look like a LinkedIn profile PDF (no name found)')
  const name = right[nameIdx].text
  const firstSection = right.findIndex((l, i) => i > nameIdx && near(l.size, SIZE.section))
  const headerLines = right.slice(nameIdx + 1, firstSection < 0 ? undefined : firstSection).filter((l) => near(l.size, SIZE.company))
  const location = headerLines.length > 1 ? headerLines[headerLines.length - 1].text : undefined
  const headline = headerLines.length > 1 ? headerLines.slice(0, -1).map((l) => l.text).join(' ') : headerLines[0]?.text

  // --- Experience section
  const expStart = right.findIndex((l) => near(l.size, SIZE.section) && /^experience$/i.test(l.text))
  const roles: ParsedRole[] = []
  if (expStart < 0) {
    warnings.push('No Experience section found')
  } else {
    const expEnd = right.findIndex((l, i) => i > expStart && near(l.size, SIZE.section))
    const exp = right.slice(expStart + 1, expEnd < 0 ? undefined : expEnd)
    let company: string | undefined
    let role: ParsedRole | undefined
    let stage: 'afterTitle' | 'afterDates' | 'body' = 'body'
    for (let i = 0; i < exp.length; ) {
      const l = exp[i]
      if (near(l.size, SIZE.company)) {
        const [text, next] = takeWrapped(exp, i, SIZE.company)
        company = text
        role = undefined
        i = next
        continue
      }
      if (near(l.size, SIZE.title)) {
        const [text, next] = takeWrapped(exp, i, SIZE.title)
        if (!company) {
          warnings.push(`Job title "${text}" has no company above it; skipped`)
        } else {
          role = { company, title: text, kind: classifyTitle(text), current: false }
          roles.push(role)
          stage = 'afterTitle'
        }
        i = next
        continue
      }
      // body-size lines
      const dm = l.text.match(DATE_RANGE)
      if (role && stage === 'afterTitle' && dm) {
        role.start = parseYM(dm[1], dm[2])
        if (dm[5]) role.current = true
        else role.end = parseYM(dm[3], dm[4])
        stage = 'afterDates'
      } else if (role && stage === 'afterDates' && l.text.length <= 60 && !/[.!?]$/.test(l.text) && !l.text.includes('•')) {
        role.location = l.text
        stage = 'body'
      } else if (!role && TENURE.test(l.text)) {
        // total tenure under a multi-role company header; ignore
      } else if (role) {
        role.description = role.description ? `${role.description}\n${l.text}` : l.text
        stage = 'body'
      }
      i++
    }
    for (const r of roles) if (!r.start) warnings.push(`No dates for "${r.title}" at ${r.company}`)
  }

  // --- Education section: school (company-size line), then degree and years (body-size lines)
  const education: ParsedEducation[] = []
  const eduStart = right.findIndex((l) => near(l.size, SIZE.section) && /^education$/i.test(l.text))
  if (eduStart >= 0) {
    const eduEnd = right.findIndex((l, i) => i > eduStart && near(l.size, SIZE.section))
    const edu = right.slice(eduStart + 1, eduEnd < 0 ? undefined : eduEnd)
    for (let i = 0; i < edu.length; ) {
      if (near(edu[i].size, SIZE.company)) {
        const [school, next] = takeWrapped(edu, i, SIZE.company)
        let detail = ''
        let j = next
        while (j < edu.length && !near(edu[j].size, SIZE.company)) detail = `${detail} ${edu[j++].text}`.trim()
        const years = detail.match(/\(\s*(?:[A-Za-z]+\s+)?(\d{4})\s*(?:-\s*(?:[A-Za-z]+\s+)?(\d{4}))?\s*\)\s*$/)
        const degree = detail.replace(/\s*·?\s*\([^()]*\)\s*$/, '').replace(/\s*·\s*$/, '').trim()
        education.push({
          school,
          ...(degree && { degree }),
          ...(years?.[1] && { startYear: Number(years[1]) }),
          ...(years?.[2] && { endYear: Number(years[2]) }),
        })
        i = j
      } else i++
    }
  }

  // A role listed twice (LinkedIn sometimes duplicates) is kept once.
  const seen = new Set<string>()
  const unique = roles.filter((r) => {
    const k = `${r.company}|${r.title}|${r.start?.year}|${r.start?.month}|${r.end?.year}|${r.current}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })

  return { name, headline, location, linkedinUrl, email, roles: unique, education, warnings }
}
