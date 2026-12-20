import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { TextItem } from '../src/importer/linkedinPdf.js'

// Synthetic profile in LinkedIn "Save to PDF" layout (fictional people and companies).
export function profile(
  name: string,
  url: string,
  jobs: [company: string, title: string, dates: string][],
  schools: [school: string, degree: string][] = [],
): TextItem[] {
  let y = 700
  const R = (size: number, str: string, page = 1): TextItem => ({ page, x: 224, y: (y -= 16), size, str })
  const items: TextItem[] = [
    { page: 1, x: 22, y: 738, size: 13, str: 'Contact' },
    { page: 1, x: 22, y: 706, size: 11, str: 'www.linkedin.com/in/' },
    { page: 1, x: 22, y: 692, size: 11, str: url },
    { page: 1, x: 99, y: 692, size: 11, str: '(LinkedIn)' },
    { page: 1, x: 224, y: 726, size: 26, str: name },
  ]
  items.push(R(12, 'Builder of things'), R(12, 'Waterloo, Ontario, Canada'), R(15.8, 'Experience'))
  let last = ''
  for (const [company, title, dates] of jobs) {
    if (company !== last) items.push(R(12, company))
    last = company
    items.push(R(11.5, title), R(10.5, dates), R(10.5, 'Waterloo, Ontario'))
  }
  items.push({ page: 1, x: 384, y: 14, size: 9, str: 'Page 1 of 1' }, R(15.8, 'Education'))
  for (const [school, degree] of schools) items.push(R(12, school), R(10.5, degree))
  return items
}

/** Renders positioned text items into a real PDF, so tests exercise the PDF text extraction too. */
export async function toPdf(items: TextItem[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = Math.max(...items.map((i) => i.page))
  for (let p = 1; p <= pages; p++) {
    const page = doc.addPage([612, 792])
    for (const it of items.filter((i) => i.page === p)) page.drawText(it.str, { x: it.x, y: it.y, size: it.size, font })
  }
  return doc.save()
}
