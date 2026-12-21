/**
 * Builds the made-up sample snapshot the live site shows until real, approved data is published:
 *   npm run build && node lib/cli/makeSample.js ../web/public/sample-graph.json
 * Every person and company here is fictional.
 */
import fs from 'node:fs'
import { buildGraph } from '../importer/buildGraph.js'
import type { ParsedProfile, ParsedRole } from '../importer/linkedinPdf.js'
import { buildSnapshot, graphToRecords } from '../model/records.js'

type Job = [company: string, title: string, start: number, end: number | null]
const PEOPLE: [name: string, jobs: Job[], schools: string[]][] = [
  ['Ingrid Halvorsen', [['Larkspur Software', 'Developer', 1997, 1999], ['Brightwave Systems', 'Co-Founder & CEO', 1999, 2008], ['Photon Labs', 'Advisor', 2010, null]], ['Lakeshore University']],
  ['Tomas Okafor', [['Larkspur Software', 'Engineer', 1996, 1999], ['Brightwave Systems', 'Co-Founder & CTO', 1999, 2007], ['Photon Labs', 'Co-Founder & CTO', 2003, 2012]], ['Lakeshore University']],
  ['Priya Venkataraman', [['Brightwave Systems', 'Engineering Manager', 2001, 2005], ['Photon Labs', 'Co-Founder & CEO', 2005, 2014], ['Kestrel Robotics', 'Co-Founder', 2009, null]], ['Lakeshore University']],
  ['Callum Reid', [['Globex Corporation', 'Mechanical Engineer', 2002, 2006], ['Photon Labs', 'Mechanical Lead', 2006, 2009], ['Kestrel Robotics', 'Co-Founder & CEO', 2009, null]], ['Grand River College']],
  ['Mei-Ling Zhou', [['Photon Labs', 'Software Engineer', 2006, 2010], ['Maple Drones', 'Co-Founder & CTO', 2010, 2019]], ['Lakeshore University']],
  ['Dmitri Sokolov', [['Initech', 'Systems Engineer', 2004, 2008], ['Photon Labs', 'Director of Engineering', 2008, 2010], ['Maple Drones', 'Co-Founder & CEO', 2010, 2019]], ['Lakeshore University']],
  ['Aisha Rahman', [['Brightwave Systems', 'Product Manager', 2004, 2010], ['Cobalt Health', 'Co-Founder & CEO', 2012, null]], ['Lakeshore University', 'Grand River College']],
  ['Henrik Lindqvist', [['Brightwave Systems', 'Senior Engineer', 2003, 2011], ['Cobalt Health', 'Co-Founder & CTO', 2012, null]], ['Lakeshore University']],
  ['Naomi Fitzgerald', [['Larkspur Software', 'Co-Founder & CEO', 1999, 2012], ['Northfield Systems', 'Board Member', 2005, 2014]], ['Grand River College']],
  ['Rafael Moreno', [['Larkspur Software', 'Developer', 2000, 2003], ['Northfield Systems', 'Co-Founder & CEO', 2004, 2016]], ['Lakeshore University']],
  ['Sunita Desai', [['Larkspur Software', 'QA Lead', 2001, 2004], ['Northfield Systems', 'Co-Founder & COO', 2004, 2016]], ['Grand River College']],
  ['Gabriel Tremblay', [['Northfield Systems', 'Engineer', 2006, 2012], ['Brightwave Systems', 'Architect', 2012, 2013], ['Riverbend Analytics', 'Co-Founder & CEO', 2013, null]], ['Lakeshore University']],
  ['Freya Lindgren', [['Brightwave Systems', 'Data Scientist', 2009, 2013], ['Riverbend Analytics', 'Co-Founder & CTO', 2013, null]], ['Lakeshore University']],
  ['Oluwaseun Adeyemi', [['Riverbend Analytics', 'Head of Engineering', 2013, 2016], ['Quill Payments', 'Co-Founder & CEO', 2016, null]], ['Lakeshore University']],
  ['Hannah Kowalski', [['Riverbend Analytics', 'Product Lead', 2014, 2016], ['Quill Payments', 'Co-Founder & COO', 2016, null]], ['Grand River College']],
  ['Yusuf Karimi', [['Kestrel Robotics', 'Perception Lead', 2011, 2015], ['Tamarack AI', 'Co-Founder & CEO', 2015, null]], ['Lakeshore University']],
  ['Beatrice Laurent', [['Maple Drones', 'Software Engineer', 2011, 2015], ['Kestrel Robotics', 'Engineer', 2015, 2016], ['Tamarack AI', 'Co-Founder & CTO', 2015, null]], ['Lakeshore University']],
  ['Jonas Eriksen', [['Photon Labs', 'Intern', 2007, 2008], ['Maple Drones', 'Engineer', 2012, 2016], ['Juniper Design', 'Co-Founder & CEO', 2018, null]], ['Grand River College']],
  ['Camille Duval', [['Tamarack AI', 'Designer', 2016, 2018], ['Juniper Design', 'Co-Founder', 2018, null]], ['Grand River College']],
  ['Elliot Brandt', [['Kestrel Robotics', 'Engineer', 2010, 2014], ['Innovation Hub', 'Mentor', 2014, null]], ['Lakeshore University']],
  ['Lucia Fernandez', [['Cobalt Health', 'Engineer', 2013, 2018], ['Globex Corporation', 'Staff Engineer', 2018, null]], ['Lakeshore University']],
  ['Marcus Obi', [['Brightwave Systems', 'Engineer', 2002, 2006], ['Initech', 'Manager', 2006, 2012], ['Maple Drones', 'Engineer', 2012, 2019]], ['Grand River College']],
  ['Saoirse Gallagher', [['Northfield Systems', 'Marketing Lead', 2008, 2014], ['Quill Payments', 'Head of Growth', 2016, null]], ['Grand River College']],
  ['Linnea Berg', [['Photon Labs', 'Software Engineer', 2008, 2014], ['Globex Corporation', 'Senior Engineer', 2014, 2018], ['Quill Payments', 'Engineer', 2018, null]], ['Lakeshore University']],
  ['Ravi Patel', [['Photon Labs', 'Hardware Engineer', 2009, 2014], ['Globex Corporation', 'Hardware Lead', 2014, 2017]], ['Grand River College']],
  ['Viktor Novak', [['Riverbend Analytics', 'Engineer', 2015, 2019], ['Tamarack AI', 'Engineer', 2019, null]], ['Lakeshore University']],
]
const WATERLOO_AREA_OUTSIDERS = ['Innovation Hub']

const profiles: ParsedProfile[] = PEOPLE.map(([name, jobs, schools]) => ({
  name,
  headline: undefined,
  roles: jobs.map(([company, title, start, end]): ParsedRole => ({
    company,
    title,
    kind: /co-?founder/i.test(title) ? 'founder' : /advisor|mentor/i.test(title) ? 'advisor' : /board/i.test(title) ? 'board' : 'employee',
    start: { year: start },
    ...(end ? { end: { year: end }, current: false } : { current: true }),
  })),
  education: schools.map((school) => ({ school, startYear: 1990, endYear: 1995 })),
  warnings: [],
}))
void WATERLOO_AREA_OUTSIDERS

const out = process.argv[2]
if (!out) {
  console.error('usage: makeSample <out.json>')
  process.exit(2)
}
// Photon Labs was acquired by Globex in 2014; the people who stayed did not change jobs.
const { graph } = buildGraph(profiles, { events: [{ kind: 'acquisition', companyId: 'photon-labs', intoCompanyId: 'globex', year: 2014 }] })
const records = graphToRecords(graph, 'sample')
// Made-up founding years for schools and support organizations, and made-up funds that backed some companies.
for (const [id, y] of [['lakeshore-university', 1957], ['grand-river-college', 1967], ['innovation-hub', 2008], ['globex', 1996], ['initech', 1999]] as const) {
  const c = records.companies.get(id)
  if (c) records.companies.set(id, { ...c, foundedYear: y })
}
const at = '2026-01-01T00:00:00.000Z'
records.funds = new Map([
  ['northern-seed-fund', { slug: 'northern-seed-fund', name: 'Northern Seed Fund', kind: 'fund' as const, foundedYear: 2005, city: 'Waterloo', updatedAt: at }],
  ['lakeshore-angels', { slug: 'lakeshore-angels', name: 'Lakeshore Angels', kind: 'angel-network' as const, foundedYear: 2011, city: 'Kitchener', updatedAt: at }],
  ['spruce-capital', { slug: 'spruce-capital', name: 'Spruce Capital', kind: 'fund' as const, foundedYear: 2014, city: 'Toronto', updatedAt: at }],
])
records.investments = new Map(
  ([['northern-seed-fund', 'photon-labs', 2004], ['northern-seed-fund', 'kestrel-robotics', 2010], ['lakeshore-angels', 'kestrel-robotics', 2011], ['lakeshore-angels', 'maple-drones', 2011], ['spruce-capital', 'tamarack-ai', 2016], ['spruce-capital', 'quill-payments', 2017], ['spruce-capital', 'riverbend-analytics', 2014]] as const).map(([fundId, companyId, year]) => [
    `${fundId}--${companyId}`,
    { fundId, companyId, year, confirmed: true, addedBy: 'sample' },
  ]),
)
records.fundRoles = new Map(
  ([['northern-seed-fund', 'ingrid-halvorsen', 'Partner', 2009], ['northern-seed-fund', 'naomi-fitzgerald', 'Venture partner', 2013], ['lakeshore-angels', 'priya-venkataraman', 'Angel', 2015], ['spruce-capital', 'tomas-okafor', 'Advisor', 2014], ['spruce-capital', 'aisha-rahman', 'Partner', 2020]] as const).map(([fundId, personId, title, startYear]) => [
    `${fundId}--${personId}`,
    { fundId, personId, title, startYear, current: true, confirmed: true, addedBy: 'sample' },
  ]),
)
// Fixed date, so the sample file only changes when the data does.
const snap = buildSnapshot(records, {}, '2026-01-01T00:00:00.000Z')
fs.writeFileSync(out, JSON.stringify({ ...snap, sample: true }, null, 1))
console.error(`${snap.people.length} people, ${snap.companies.length} companies, ${snap.lineage.length} lineage links`)
