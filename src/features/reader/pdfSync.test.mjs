import assert from 'node:assert/strict'
import test from 'node:test'
import {
  alignPdfPagesToWords,
  alignSinglePageNearWord,
  prepareAudioIndex,
  resolvePdfPageForWord,
} from './pdfSync.ts'

function makeWords(textList) {
  let t = 0
  return textList.map((p) => {
    const start = Math.round(t * 100) / 100
    t += 0.35
    const end = Math.round(t * 100) / 100
    return { p, i: start, f: end }
  })
}

function makePageTokens(lines, startTop = 18, lineStep = 4) {
  const compact = []
  for (let li = 0; li < lines.length; li++) {
    const top = startTop + li * lineStep
    const words = lines[li].split(/\s+/).filter(Boolean)
    let left = 8
    for (const w of words) {
      const width = Math.max(2, w.length * 1.1)
      compact.push([w, left, top, width, 2.2])
      left += width + 1.2
    }
  }
  return compact
}

test('separates audioTokens index from wordIndex when multi-word or punctuation entries drift', () => {
  const words = []
  const pages = []
  let t = 0

  for (let p = 1; p <= 20; p++) {
    // Inject punctuation-only words (audioTokens < words) and multi-word entries (audioTokens > words)
    if (p % 2 === 0) {
      words.push({ p: '—', i: t, f: t + 0.1 })
      words.push({ p: '•', i: t + 0.1, f: t + 0.2 })
      t += 0.2
    }

    const bodyTokens = []
    for (let k = 0; k < 24; k++) {
      bodyTokens.push(`pag${p}palavra${k}`)
    }

    if (p % 3 === 0) {
      // Collapse 6 tokens into a single word entry (legacy TTS alignment behavior)
      words.push({ p: bodyTokens.slice(0, 6).join(' '), i: t, f: t + 1.5 })
      t += 1.5
      for (const tok of bodyTokens.slice(6)) {
        words.push({ p: tok, i: t, f: t + 0.3 })
        t += 0.3
      }
    } else {
      for (const tok of bodyTokens) {
        words.push({ p: tok, i: t, f: t + 0.3 })
        t += 0.3
      }
    }

    const header = p % 2 === 0 ? `${p} LIVRO DE TESTE` : `CAPITULO 1 TESTE ${p}`
    const tokens = [
      ...makePageTokens([header], 4, 3),
      ...makePageTokens([bodyTokens.slice(0, 12).join(' '), bodyTokens.slice(12).join(' ')], 18, 5),
    ]
    pages.push({ pageNumber: p, tokens })
  }

  const prepared = prepareAudioIndex(words)
  const { pageRanges, pageWordPositions } = alignPdfPagesToWords(pages, prepared, pages.length)

  assert.equal(pageRanges.length, 20)
  let prevEnd = -1
  for (const r of pageRanges) {
    assert.equal(r.isAnchored, true, `Page ${r.pageNumber} should be anchored`)
    assert.ok(r.startWordIndex > prevEnd, `Page ${r.pageNumber} must be strictly monotonic`)
    assert.ok(r.endWordIndex >= r.startWordIndex)
    assert.ok((pageWordPositions.get(r.pageNumber)?.length ?? 0) >= 20)
    prevEnd = r.endWordIndex
  }
})

test('missing audio page does not teleport cursor far forward or break subsequent pages', () => {
  const words = []
  const pages = []

  // Build 12 pages; page 5 is missing from audio, and page 5 shares a 4-gram with page 10
  const sharedPhrase = 'referencia cruzada muito comum'
  const rawAudioWords = []

  for (let p = 1; p <= 12; p++) {
    const body = []
    for (let k = 0; k < 30; k++) {
      body.push(`capitulo${p}termo${k}`)
    }
    if (p === 5 || p === 10) {
      body.splice(10, 0, ...sharedPhrase.split(' '))
    }

    const header = `CAPITULO 4 PARANOIA PRAGMATICA ${p}`
    pages.push({
      pageNumber: p,
      tokens: [
        ...makePageTokens([header], 4, 3),
        ...makePageTokens([body.slice(0, 15).join(' '), body.slice(15).join(' ')], 18, 5),
      ],
    })

    if (p !== 5) {
      rawAudioWords.push(...body)
    }
  }

  words.push(...makeWords(rawAudioWords))
  const prepared = prepareAudioIndex(words)
  const { pageRanges } = alignPdfPagesToWords(pages, prepared, pages.length)

  const byPage = new Map(pageRanges.map((r) => [r.pageNumber, r]))
  assert.equal(byPage.get(5).isAnchored, false, 'Missing page 5 must stay unanchored')
  assert.equal(byPage.get(5).isImageOnly, false, 'Missing text page must not be flagged image-only')
  assert.equal(byPage.get(6).isAnchored, true, 'Page 6 after missing page must anchor cleanly')
  assert.equal(byPage.get(10).isAnchored, true, 'Page 10 must anchor cleanly at its true spot')
  assert.equal(byPage.get(12).isAnchored, true, 'Page 12 must anchor cleanly')

  // Verify strict monotonicity and non-overlap across anchored pages
  let prevEnd = -1
  for (const r of pageRanges) {
    if (!r.isAnchored) continue
    assert.ok(r.startWordIndex > prevEnd, `Overlap or backward anchor at page ${r.pageNumber}`)
    prevEnd = r.endWordIndex
  }
})

test('short-jump weak cluster on missing page does not steal subsequent fully-present page', () => {
  const rawAudioWords = []
  const pages = []

  for (let p = 1; p <= 8; p++) {
    const body = Array.from({ length: 36 }, (_, k) => `idxp${p}item${k}`)
    if (p === 4) {
      // Missing page 4 only contains a short cross-reference that happens to appear inside page 7
      const fakeBody = [
        ...Array.from({ length: 28 }, (_, k) => `ausente${k}`),
        'idxp7item5',
        'idxp7item6',
        'idxp7item7',
        'idxp7item8',
      ]
      pages.push({
        pageNumber: p,
        tokens: makePageTokens([fakeBody.slice(0, 16).join(' '), fakeBody.slice(16).join(' ')], 18, 5),
      })
      continue
    }

    pages.push({
      pageNumber: p,
      tokens: makePageTokens([body.slice(0, 18).join(' '), body.slice(18).join(' ')], 18, 5),
    })
    rawAudioWords.push(...body)
  }

  const words = makeWords(rawAudioWords)
  const prepared = prepareAudioIndex(words)
  const { pageRanges } = alignPdfPagesToWords(pages, prepared, pages.length)
  const byPage = new Map(pageRanges.map((r) => [r.pageNumber, r]))

  assert.equal(byPage.get(4).isAnchored, false, 'Weak cross-ref match on missing page 4 must be rejected')
  assert.equal(byPage.get(5).isAnchored, true, 'Page 5 must remain anchored')
  assert.equal(byPage.get(6).isAnchored, true, 'Page 6 must remain anchored')
  assert.equal(byPage.get(7).isAnchored, true, 'Page 7 must remain anchored')
  assert.equal(byPage.get(8).isAnchored, true, 'Page 8 must remain anchored')
})

test('handles reordered top-of-page code box without delaying page start', () => {
  const rawAudioWords = []
  const pages = []

  for (let p = 1; p <= 4; p++) {
    const prose = Array.from({ length: 40 }, (_, k) => `texto${p}w${k}`)
    if (p === 2) {
      const codeBox = Array.from({ length: 14 }, (_, k) => `codigo2c${k}`)
      // Audio narrates prose first, then codeBox at the end of page 2
      rawAudioWords.push(...prose, ...codeBox)
      // PDF visual order has codeBox at the TOP, followed by prose
      pages.push({
        pageNumber: 2,
        tokens: [
          ...makePageTokens([codeBox.join(' ')], 16, 4),
          ...makePageTokens([prose.slice(0, 20).join(' '), prose.slice(20).join(' ')], 26, 4),
        ],
      })
    } else {
      rawAudioWords.push(...prose)
      pages.push({
        pageNumber: p,
        tokens: makePageTokens([prose.slice(0, 20).join(' '), prose.slice(20).join(' ')], 18, 4),
      })
    }
  }

  const words = makeWords(rawAudioWords)
  const prepared = prepareAudioIndex(words)
  const { pageRanges, pageWordPositions } = alignPdfPagesToWords(pages, prepared, pages.length)
  const p2 = pageRanges.find((r) => r.pageNumber === 2)

  assert.ok(p2 && p2.isAnchored)
  // Page 1 has 40 words (0..39); page 2 must start at ~40, NOT at 80 (where codeBox starts)
  assert.ok(p2.startWordIndex <= 42, `Expected page 2 start near 40, got ${p2.startWordIndex}`)
  assert.ok(p2.endWordIndex >= 90, `Expected page 2 end near 93, got ${p2.endWordIndex}`)
  assert.ok((pageWordPositions.get(2)?.length ?? 0) >= 50)
})

test('partial non-contiguous streaming batch does not swallow unextracted middle pages', () => {
  const rawAudioWords = []
  const allPages = []
  for (let p = 1; p <= 30; p++) {
    const body = Array.from({ length: 30 }, (_, k) => `stream${p}tok${k}`)
    rawAudioWords.push(...body)
    allPages.push({
      pageNumber: p,
      tokens: makePageTokens([body.slice(0, 15).join(' '), body.slice(15).join(' ')], 18, 4),
    })
  }

  const words = makeWords(rawAudioWords)
  const prepared = prepareAudioIndex(words)

  // Simulate pages 1..8 extracted + priority page 25 jumped to before 9..24 arrived
  const partialBatch = [...allPages.slice(0, 8), allPages[24]]
  const { pageRanges } = alignPdfPagesToWords(partialBatch, prepared, 30)
  const p8 = pageRanges.find((r) => r.pageNumber === 8)
  const p25 = pageRanges.find((r) => r.pageNumber === 25)

  assert.ok(p8 && p8.isAnchored)
  assert.ok(p25 && p25.isAnchored)
  assert.ok(
    p8.endWordIndex < 420,
    `Page 8 should cap its tail instead of swallowing to page 25 (got end=${p8.endWordIndex})`
  )
  assert.ok(p25.startWordIndex >= 710 && p25.startWordIndex <= 730, `Page 25 should anchor near 720, got ${p25.startWordIndex}`)

  // Single-page priority alignment should also locate page 25 accurately
  const quick = alignSinglePageNearWord(allPages[24], prepared, 725)
  assert.ok(quick && quick.range.isAnchored)
  assert.equal(resolvePdfPageForWord(pageRanges, 725, 30, words.length), 25)
})
