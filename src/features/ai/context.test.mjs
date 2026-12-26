import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AI_CONTEXT_LIMITS,
  buildReadExcerptForQuiz,
  buildSelectionContext,
  expandWordToSentenceRange,
  getSelectedTextFromRange,
  parseRawTextToTutorData,
} from './context.ts'

function makeWords(text) {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => ({ p }))
}

test('expandWordToSentenceRange expands a middle word to full sentence bounds (.!?).', () => {
  const words = makeWords(
    'Primeira frase completa aqui. A segunda frase tem varias palavras importantes! Terceira frase final?'
  )
  // "varias" is inside the second sentence
  const targetIdx = words.findIndex((w) => w.p === 'varias')
  assert.ok(targetIdx > 0)

  const range = expandWordToSentenceRange(words, targetIdx)
  const selected = getSelectedTextFromRange(words, range)

  assert.equal(selected, 'A segunda frase tem varias palavras importantes!')
  assert.ok(targetIdx >= range.start && targetIdx <= range.end)
})

test('expandWordToSentenceRange respects the 350-char maximum limit on very long sentences', () => {
  const longSentence = Array.from({ length: 120 }, (_, i) => `palavra${i}`).join(' ') + '.'
  const words = makeWords(longSentence)
  const midIdx = 60

  const range = expandWordToSentenceRange(words, midIdx)
  const selected = getSelectedTextFromRange(words, range)

  assert.ok(selected.length <= AI_CONTEXT_LIMITS.maxExplainSelectedChars)
  assert.ok(midIdx >= range.start && midIdx <= range.end)
  assert.ok(selected.includes('palavra60'))
})

test('buildSelectionContext builds adaptive surrounding context and enforces 600-char limit', () => {
  const sentences = Array.from(
    { length: 40 },
    (_, i) => `Frase numero ${i} com explicacao detalhada sobre narrativa sincronizada.`
  ).join(' ')
  const words = makeWords(sentences)

  // Single word selection (uses +/- 18 window)
  const shortCtx = buildSelectionContext(
    words,
    { start: 100, end: 100 },
    100,
    'Livro Teste',
    'Capítulo 2'
  )
  assert.equal(shortCtx.bookTitle, 'Livro Teste')
  assert.equal(shortCtx.chapter, 'Capítulo 2')
  assert.ok(shortCtx.selectedText.length > 0)
  assert.ok(shortCtx.surroundingContext)
  assert.ok(shortCtx.surroundingContext.length <= AI_CONTEXT_LIMITS.maxExplainContextChars)

  // Longer selection (uses +/- 30 window, still capped strictly at 600 chars)
  const longCtx = buildSelectionContext(
    words,
    { start: 120, end: 138 },
    125,
    'Livro Teste',
    'Capítulo 2'
  )
  assert.ok(longCtx.selectedText.length <= AI_CONTEXT_LIMITS.maxExplainSelectedChars)
  assert.ok(longCtx.surroundingContext)
  assert.ok(longCtx.surroundingContext.length <= AI_CONTEXT_LIMITS.maxExplainContextChars)
})

test('buildReadExcerptForQuiz enforces anti-spoiler boundary, 2400-char cap, and max 3 read highlights', () => {
  const readSentences = Array.from(
    { length: 70 },
    (_, i) => `Paragrafo lido ${i} descrevendo eventos anteriores da historia.`
  ).join(' ')
  const unreadSentences = 'SPOILER_SECRETO o vilao era o mordomo desde o inicio.'
  const readWords = makeWords(readSentences)
  const allWords = [...readWords, ...makeWords(unreadSentences)]

  const maxReadIdx = readWords.length - 1
  const bookmarks = [
    { selectedText: 'Destaque 1 antigo', wordIndex: 5, endWordIndex: 8 },
    { selectedText: 'Destaque 2 medio', wordIndex: 40, endWordIndex: 44 },
    { selectedText: 'Destaque 3 recente', wordIndex: 90, endWordIndex: 95 },
    { selectedText: 'Destaque 4 mais recente', wordIndex: 120, endWordIndex: 125 },
    {
      selectedText: 'SPOILER_HIGHLIGHT nao deve aparecer',
      wordIndex: maxReadIdx + 2,
      endWordIndex: maxReadIdx + 5,
    },
  ]

  const result = buildReadExcerptForQuiz({
    words: allWords,
    activeWordIndex: maxReadIdx - 10,
    visiblePageEndWordIndex: maxReadIdx,
    bookmarks,
    bookTitle: 'O Mistério',
    chapter: 'Capítulo 4',
  })

  assert.equal(result.maxReadIndex, maxReadIdx)
  assert.ok(result.readExcerpt.length >= AI_CONTEXT_LIMITS.minQuizExcerptChars)
  assert.ok(result.readExcerpt.length <= AI_CONTEXT_LIMITS.maxQuizExcerptChars)
  assert.equal(result.readExcerpt.includes('SPOILER_SECRETO'), false)
  assert.equal(result.highlights.length, 3)
  assert.equal(
    result.highlights.some((h) => h.includes('SPOILER_HIGHLIGHT')),
    false
  )
  assert.equal(result.highlights[0], 'Destaque 4 mais recente')
})

test('parseRawTextToTutorData parses markdown bullets with bold labels and fallback paragraphs', () => {
  const markdown = [
    '### Ideia central do trecho',
    'O autor contrasta rotina e criatividade.',
    '- **Disciplina:** cria espaço previsível para o foco.',
    '- **Curiosidade:** amplia o repertório de soluções.',
    'Em resumo, ambos trabalham juntos no texto.',
  ].join('\n')

  const parsed = parseRawTextToTutorData(markdown)
  assert.ok(parsed)
  assert.equal(parsed.headline, 'Ideia central do trecho')
  assert.equal(parsed.intro, 'O autor contrasta rotina e criatividade.')
  assert.equal(parsed.bullets?.length, 2)
  assert.deepEqual(parsed.bullets?.[0], {
    label: 'Disciplina',
    text: 'cria espaço previsível para o foco.',
  })
  assert.equal(parsed.conclusion, 'Em resumo, ambos trabalham juntos no texto.')

  const plainParagraphs = parseRawTextToTutorData(
    'Resumo curto\n\nEste parágrafo explica o conceito principal sem listas.'
  )
  assert.ok(plainParagraphs)
  assert.equal(plainParagraphs.headline, 'Resumo curto')
  assert.equal(
    plainParagraphs.intro,
    'Este parágrafo explica o conceito principal sem listas.'
  )

  assert.equal(parseRawTextToTutorData('   '), null)
})

test('buildReadExcerptForQuiz isolates current chapter and supports reviewing a previous read chapter without spoilers', () => {
  const ch1Words = makeWords(
    'CAP1_UNICO este primeiro capitulo explica fundamentos de postura e linguagem corporal no dia a dia com varios exemplos claros.'
  )
  const ch2Words = makeWords(
    'CAP2_ATUAL este segundo capitulo aborda gestos com as maos, palma aberta e sinais de confianca durante apresentacoes.'
  )
  const ch3Words = makeWords(
    'CAP3_SPOILER segredo futuro do terceiro capitulo que o leitor ainda nao alcancou.'
  )

  const words = [...ch1Words, ...ch2Words, ...ch3Words]
  const ch2Start = ch1Words.length
  const ch3Start = ch1Words.length + ch2Words.length

  const chapters = [
    { id: 'ch-1', title: '1. Postura', wordIndex: 0, endWordIndex: ch2Start - 1 },
    { id: 'ch-2', title: '2. Mãos', wordIndex: ch2Start, endWordIndex: ch3Start - 1 },
    { id: 'ch-3', title: '3. Futuro', wordIndex: ch3Start, endWordIndex: words.length - 1 },
  ]

  // Reading inside ch-2: should isolate ch-2 (no CAP1_UNICO and no CAP3_SPOILER)
  const currentRes = buildReadExcerptForQuiz({
    words,
    activeWordIndex: ch3Start - 1,
    visiblePageEndWordIndex: ch3Start - 1,
    chapters,
    bookTitle: 'Linguagem Corporal',
  })
  assert.equal(currentRes.chapter, '2. Mãos')
  assert.equal(currentRes.readExcerpt.includes('CAP2_ATUAL'), true)
  assert.equal(currentRes.readExcerpt.includes('CAP1_UNICO'), false)
  assert.equal(currentRes.readExcerpt.includes('CAP3_SPOILER'), false)

  // Explicitly reviewing already-read ch-1
  const prevRes = buildReadExcerptForQuiz({
    words,
    activeWordIndex: ch3Start - 1,
    visiblePageEndWordIndex: ch3Start - 1,
    chapters,
    targetChapterId: 'ch-1',
    bookTitle: 'Linguagem Corporal',
  })
  assert.equal(prevRes.chapter, '1. Postura')
  assert.equal(prevRes.readExcerpt.includes('CAP1_UNICO'), true)
  assert.equal(prevRes.readExcerpt.includes('CAP2_ATUAL'), false)

  // Requesting unread ch-3 must NOT leak spoiler words
  const futureRes = buildReadExcerptForQuiz({
    words,
    activeWordIndex: ch3Start - 1,
    visiblePageEndWordIndex: ch3Start - 1,
    chapters,
    targetChapterId: 'ch-3',
    bookTitle: 'Linguagem Corporal',
  })
  assert.equal(futureRes.readExcerpt.includes('CAP3_SPOILER'), false)
})
