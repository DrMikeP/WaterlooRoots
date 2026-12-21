/**
 * Browser test for the ecosystem cards' hover intent. Needs a running preview of the built site and Playwright:
 *   npm run build && npx vite preview --port 4173 &   then   node e2e/hover-intent.cjs
 * (BASE_URL overrides the address; NODE_PATH must reach a Playwright install.)
 */
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

const BASE = process.env.BASE_URL ?? 'http://localhost:4173/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(BASE)
  await page.waitForSelector('.thread-hit', { state: 'attached' })
  await page.locator('.eco-stage').scrollIntoViewIfNeeded()
  await page.evaluate(() => document.querySelector('.eco-scroll').scrollTo({ left: 0 }))

  // 1. Pointer moves diagonally from a thread to a person in its card, crossing another thread, and clicks them.
  const threadCount = await page.locator('.thread-hit').count()
  let done = false
  for (let i = 0; i < threadCount && !done; i++) {
    await page.mouse.move(2, 2)
    await sleep(700)
    // A visible point in the middle of this thread, in page coordinates.
    const start = await page.evaluate((i) => {
      const el = document.querySelectorAll('.thread-hit')[i]
      const m = el.getScreenCTM()
      const len = el.getTotalLength()
      for (const f of [0.5, 0.4, 0.6, 0.3, 0.7]) {
        const q = el.getPointAtLength(len * f)
        const x = q.x * m.a + m.e, y = q.y * m.d + m.f
        if (x > 5 && x < innerWidth - 400 && y > 5 && y < innerHeight - 300 && document.elementFromPoint(x, y) === el) return { x, y }
      }
      return null
    }, i)
    if (!start) continue
    await page.mouse.move(start.x, start.y)
    await sleep(250)
    if ((await page.locator('.thread-card').count()) !== 1) continue
    const title = await page.locator('.thread-card b').first().innerText()
    const chip = await page.locator('.thread-card .chip').first().boundingBox()
    if (!chip) continue
    const target = { x: chip.x + chip.width / 2, y: chip.y + chip.height / 2 }
    // Which other threads lie under the straight path?
    const steps = 30
    const path = Array.from({ length: steps + 1 }, (_, k) => ({ x: start.x + ((target.x - start.x) * k) / steps, y: start.y + ((target.y - start.y) * k) / steps }))
    const crossed = await page.evaluate(({ path, i }) => {
      const all = [...document.querySelectorAll('.thread-hit')]
      const hit = new Set()
      for (const p of path) for (const el of document.elementsFromPoint(p.x, p.y)) if (el.classList.contains('thread-hit') && all.indexOf(el) !== i) hit.add(all.indexOf(el))
      return [...hit]
    }, { path, i })
    if (crossed.length === 0) continue
    console.log(`thread #${i} "${title}": path to the first person crosses ${crossed.length} other thread(s)`)
    const name = (await page.locator('.thread-card .chip').first().innerText()).split('\n').pop().split('·')[0].trim()
    for (const p of path) {
      await page.mouse.move(p.x, p.y)
      await sleep(16)
      assert.equal(await page.locator('.thread-card').count(), 1, 'card disappeared on the way')
      assert.equal(await page.locator('.thread-card b').first().innerText(), title, 'card swapped to another thread on the way')
    }
    await page.mouse.click(target.x, target.y)
    await sleep(200)
    assert.equal(await page.locator('.person-card').count(), 1, 'person panel did not open')
    assert.ok((await page.locator('.person-card h2').innerText()).includes(name), 'wrong person opened')
    done = true
  }
  assert.ok(done, 'found no thread whose path to a person crosses another thread')
  await page.keyboard.press('Escape')
  await page.locator('.person-card .close').click()

  // 2. A card hides after the pointer goes far away.
  await page.mouse.move(2, 2)
  await sleep(700)
  const pt = await page.evaluate(() => {
    const el = document.querySelectorAll('.thread-hit')[0]
    const m = el.getScreenCTM()
    const q = el.getPointAtLength(el.getTotalLength() * 0.5)
    return { x: q.x * m.a + m.e, y: q.y * m.d + m.f }
  })
  if (pt.x > 5 && pt.x < 880 && pt.y > 5 && pt.y < 600) {
    await page.mouse.move(pt.x, pt.y)
    await sleep(250)
    assert.equal(await page.locator('.thread-card').count(), 1)
    await page.mouse.move(pt.x < 600 ? 1100 : 20, pt.y < 400 ? 800 : 100, { steps: 6 })
    await sleep(700)
    assert.equal(await page.locator('.thread-card').count(), 0, 'card should hide after a grace period')
  }

  // 3. Keyboard: focusing a logo previews it; Escape closes the card and keeps focus on the logo.
  await page.mouse.move(2, 2)
  for (let k = 0; k < 40; k++) {
    await page.keyboard.press('Tab')
    if (await page.evaluate(() => document.activeElement?.classList.contains('logo'))) break
  }
  assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('logo')), 'could not tab to a logo')
  await sleep(100)
  assert.equal(await page.locator('.eco-card[role=status]').count(), 1, 'focus should open the preview')
  const label = await page.evaluate(() => document.activeElement.getAttribute('aria-label'))
  await page.keyboard.press('Escape')
  await sleep(100)
  assert.equal(await page.locator('.eco-card').count(), 0, 'Escape should close the card')
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), label, 'focus should stay on the logo')

  // 4. Clicking a thread pins its card with a visible close button.
  await page.mouse.move(2, 2)
  await sleep(300)
  const on = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.thread-hit')]
    for (const el of els) {
      const m = el.getScreenCTM()
      const q = el.getPointAtLength(el.getTotalLength() * 0.5)
      const x = q.x * m.a + m.e, y = q.y * m.d + m.f
      if (x > 5 && x < 800 && y > 5 && y < 600 && document.elementFromPoint(x, y) === el) return { x, y }
    }
    return null
  })
  await page.mouse.click(on.x, on.y)
  await sleep(200)
  assert.equal(await page.locator('.thread-card.pinned .close').count(), 1, 'clicked card should be pinned with a close button')
  await page.mouse.move(1200, 850, { steps: 5 })
  await sleep(800)
  assert.equal(await page.locator('.thread-card.pinned').count(), 1, 'a pinned card stays open')
  await page.locator('.thread-card .close').click()
  assert.equal(await page.locator('.thread-card').count(), 0)

  await browser.close()
  console.log('hover-intent e2e: ok')
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
