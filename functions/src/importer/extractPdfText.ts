import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { TextItem } from './linkedinPdf.js'

/** Pull positioned text (with font size) out of a PDF. Runs in Node (Cloud Functions, CLI). */
export async function extractPdfText(data: Uint8Array): Promise<TextItem[]> {
  const task = getDocument({ data, useSystemFonts: true })
  const doc = await task.promise
  const out: TextItem[] = []
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue
        const [, , c, d, x, y] = it.transform as number[]
        out.push({ page: p, x, y, size: Math.round(Math.hypot(c, d) * 10) / 10, str: it.str })
      }
    }
  } finally {
    await task.destroy()
  }
  return out
}
