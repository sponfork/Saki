// Download official hero portraits from Moonton's hero list into public/portraits/<slug>.jpg.
//
// Source: the hero list behind https://www.mobilelegends.com/en/hero (Moonton's API + image CDN).
// Art © Moonton: the files are gitignored and downloaded at build time (Vercel / Docker).
// Never fails the build: if anything goes wrong the site shows initials instead.
//
//   npm run portraits            # only missing files
//   npm run portraits -- --force # re-download everything (after a game patch)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
// Lives outside the frontend folder; on Vercel the frontend service build can still read it
// because the whole repo is checked out. If it can't, we skip portraits (initials).
const HEROES_JSON = join(HERE, '..', '..', 'data', 'heroes.json')
const OUT_DIR = join(HERE, '..', 'public', 'portraits')
const HERO_LIST_URL = 'https://api.gms.moontontech.com/api/gms/source/2669606/2756564'
const USER_AGENT = 'SakiDraftCoach/1.0 (https://github.com/sponfork/Saki)'
const DELAY_MS = 300
const force = process.argv.includes('--force')

// Same rule as scraper/names.py normalize_name(): "X.Borg" == "x-borg" == "xborg".
const normalize = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Most portraits are JPEG; a few (e.g. Wanwan) are PNG. We keep the .jpg name for all of them:
// browsers read the real format from the file's content, so the frontend needs only one URL pattern.
const isImage = (buf) =>
  (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) || // JPEG
  buf.subarray(0, 4).toString('hex') === '89504e47' || // PNG
  (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') // WebP

async function main() {
  const ours = new Map(JSON.parse(readFileSync(HEROES_JSON, 'utf8')).heroes.map((h) => [normalize(h.name), h.slug]))

  const res = await fetch(HERO_LIST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({ pageSize: 200, pageIndex: 1, filters: [], object: [],
      sorts: [{ data: { field: 'hero_id', order: 'desc' }, type: 'sequence' }] }),
  })
  if (!res.ok) throw new Error(`hero list: HTTP ${res.status}`)
  const records = (await res.json()).data.records
  console.log(`[+] Official list: ${records.length} heroes`)

  mkdirSync(OUT_DIR, { recursive: true })
  let saved = 0, skipped = 0
  const unmatched = []
  for (const rec of records) {
    const name = rec.data.hero.data.name
    const url = rec.data.head_big || rec.data.head
    const slug = ours.get(normalize(name))
    if (!slug || !url) { unmatched.push(name); continue }
    const path = join(OUT_DIR, `${slug}.jpg`)
    if (existsSync(path) && !force) { skipped++; continue }
    const img = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
    const buf = Buffer.from(await img.arrayBuffer())
    // Check the file itself: some older images are served without a Content-Type.
    if (!img.ok || !isImage(buf)) { console.log(`[!] ${name}: not an image (HTTP ${img.status})`); continue }
    writeFileSync(path, buf)
    saved++
    await sleep(DELAY_MS)
  }

  const have = new Set([...ours.values()].filter((s) => existsSync(join(OUT_DIR, `${s}.jpg`))))
  const missing = [...ours.values()].filter((s) => !have.has(s))
  console.log(`[+] Saved ${saved}, already had ${skipped} -> ${OUT_DIR}`)
  if (unmatched.length) console.log(`[!] Official heroes not in our data: ${unmatched.join(', ')}`)
  if (missing.length) console.log(`[!] Our heroes without a portrait: ${missing.join(', ')}`)
}

main().catch((err) => {
  console.log(`[!] Portrait download failed (${err.message}); the site will show initials.`)
})
