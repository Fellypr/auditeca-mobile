import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildOutlineFromMapChapters,
  buildStudyChaptersFromOutline,
  findActiveChapterAndSection,
  generateFallbackOutline,
  resolvePdfOutlineItems,
} from './utils.ts'

test('generateFallbackOutline produces honest page ranges and never generic Capítulo labels', () => {
  assert.deepEqual(generateFallbackOutline(0), [])

  const shortBook = generateFallbackOutline(3)
  assert.deepEqual(
    shortBook.map((i) => ({ title: i.title, pageNumber: i.pageNumber })),
    [
      { title: 'Página 1', pageNumber: 1 },
      { title: 'Página 2', pageNumber: 2 },
      { title: 'Página 3', pageNumber: 3 },
    ]
  )

  const mediumBook = generateFallbackOutline(20)
  assert.ok(mediumBook.length >= 4)
  for (const item of mediumBook) {
    assert.equal(/cap[ií]tulo|parte/i.test(item.title), false)
    assert.match(item.title, /^Páginas? \d+(–\d+)?$/)
  }

  const largeBook = generateFallbackOutline(180)
  assert.ok(largeBook.length >= 4)
  assert.ok(largeBook.some((i) => Array.isArray(i.items) && i.items.length === 2))
  for (const item of largeBook) {
    assert.equal(/cap[ií]tulo|parte/i.test(item.title), false)
    for (const sub of item.items ?? []) {
      assert.equal(/cap[ií]tulo|parte/i.test(sub.title), false)
      assert.match(sub.title, /^Páginas? \d+(–\d+)?$/)
    }
  }
})

test('buildOutlineFromMapChapters respects PDF page ranges in sheet mode and wordsPerPage in text mode', () => {
  const chapters = [
    { id: 'c1', title: 'Introdução', wordIndex: 0, endWordIndex: 149, startTime: 0, page: 1 },
    { id: 'c2', title: 'A Base', wordIndex: 150, endWordIndex: 349, startTime: 62, page: 2 },
    { id: 'c3', title: 'Prática', wordIndex: 350, endWordIndex: 499, startTime: 145, page: 4 },
  ]
  const pdfRanges = [
    { pageNumber: 1, startWordIndex: 0, endWordIndex: 120 },
    { pageNumber: 2, startWordIndex: 121, endWordIndex: 280 },
    { pageNumber: 3, startWordIndex: 281, endWordIndex: 499 },
  ]

  const sheetItems = buildOutlineFromMapChapters(chapters, pdfRanges, 100, { isSheetMode: true })
  assert.deepEqual(
    sheetItems.map((i) => ({ title: i.title, pageNumber: i.pageNumber, wordIndex: i.wordIndex })),
    [
      { title: 'Introdução', pageNumber: 1, wordIndex: 0 },
      { title: 'A Base', pageNumber: 2, wordIndex: 150 },
      { title: 'Prática', pageNumber: 3, wordIndex: 350 },
    ]
  )

  const textItems = buildOutlineFromMapChapters(chapters, pdfRanges, 100, { isSheetMode: false })
  assert.deepEqual(
    textItems.map((i) => ({ title: i.title, pageNumber: i.pageNumber, wordIndex: i.wordIndex })),
    [
      { title: 'Introdução', pageNumber: 1, wordIndex: 0 },
      { title: 'A Base', pageNumber: 2, wordIndex: 150 },
      { title: 'Prática', pageNumber: 4, wordIndex: 350 },
    ]
  )
})

test('resolvePdfOutlineItems enriches native PDF outline with wordIndex and converts pages in text mode', () => {
  const pdfOutline = [
    {
      id: 'pdf-1',
      title: 'Prefácio',
      pageNumber: 1,
      items: [{ id: 'pdf-1-1', title: 'Nota do autor', pageNumber: 2 }],
    },
    { id: 'pdf-2', title: 'O Método', pageNumber: 3 },
  ]
  const pdfRanges = [
    { pageNumber: 1, startWordIndex: 0, endWordIndex: 199 },
    { pageNumber: 2, startWordIndex: 200, endWordIndex: 399 },
    { pageNumber: 3, startWordIndex: 400, endWordIndex: 699 },
  ]

  const sheetOutline = resolvePdfOutlineItems(pdfOutline, pdfRanges, 100, true)
  assert.equal(sheetOutline[0].pageNumber, 1)
  assert.equal(sheetOutline[0].wordIndex, 0)
  assert.equal(sheetOutline[0].items?.[0].pageNumber, 2)
  assert.equal(sheetOutline[0].items?.[0].wordIndex, 200)
  assert.equal(sheetOutline[1].pageNumber, 3)
  assert.equal(sheetOutline[1].wordIndex, 400)

  const textOutline = resolvePdfOutlineItems(pdfOutline, pdfRanges, 100, false)
  assert.equal(textOutline[0].pageNumber, 1)
  assert.equal(textOutline[0].items?.[0].pageNumber, 3)
  assert.equal(textOutline[1].pageNumber, 5)

  const studyChapters = buildStudyChaptersFromOutline(sheetOutline, 700)
  assert.deepEqual(
    studyChapters.map((c) => ({
      title: c.title,
      wordIndex: c.wordIndex,
      endWordIndex: c.endWordIndex,
    })),
    [
      { title: 'Prefácio', wordIndex: 0, endWordIndex: 399 },
      { title: 'O Método', wordIndex: 400, endWordIndex: 699 },
    ]
  )
})

test('findActiveChapterAndSection distinguishes multiple chapters sharing the same page via wordIndex', () => {
  const outline = [
    { id: 'c1', title: 'Abertura', pageNumber: 1, wordIndex: 0 },
    { id: 'c2', title: 'Primeiro Ato', pageNumber: 1, wordIndex: 45 },
    { id: 'c3', title: 'Segundo Ato', pageNumber: 2, wordIndex: 120 },
  ]

  assert.deepEqual(findActiveChapterAndSection(outline, 1, 20), {
    chapter: 'Abertura',
    section: null,
  })
  assert.deepEqual(findActiveChapterAndSection(outline, 1, 60), {
    chapter: 'Primeiro Ato',
    section: null,
  })
  assert.deepEqual(findActiveChapterAndSection(outline, 2, 135), {
    chapter: 'Segundo Ato',
    section: null,
  })
})
