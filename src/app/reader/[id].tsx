import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import {
  AlignLeft,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronLeft,
  Highlighter,
  List,
  Maximize2,
  Minimize2,
} from 'lucide-react-native'
import { useAudioStore } from '@/features/audio/store'
import { useAudioController } from '@/features/audio/useAudioController'
import { AudioPlayerDock } from '@/features/audio/components/AudioPlayerDock'
import {
  BookIndexSheet,
  BookmarkDetailSheet,
  HighlighterBar,
  extractRangeAnchor,
  extractTextAnchor,
  findActiveChapterAndSection,
  generateFallbackOutline,
  resolveBookmarkWordIndex,
  useBookmarks,
  useCreateBookmark,
  useDeleteBookmark,
  useUpdateBookmark,
} from '@/features/bookmarks'
import { useReaderStore } from '@/features/reader/store'
import {
  TextPageCanvas,
  type TextHighlightRange,
} from '@/features/reader/components/TextPageCanvas'
import {
  PdfPageCanvas,
  type PdfHighlightRange,
} from '@/features/reader/components/PdfPageCanvas'
import { ReadingSettingsSheet } from '@/features/reader/components/ReadingSettingsSheet'
import { ResumePromptBanner } from '@/features/reader/components/ResumePromptBanner'
import { apiFetch, resolveAssetUrl } from '@/shared/api/client'
import { kv } from '@/shared/storage/kv'
import {
  colors,
  radii,
  readingThemes,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import { sanitizeWordMap } from '@/shared/utils/format'
import {
  getCategoryConfig,
  type BookRecord,
  type BookmarkCategoryId,
  type BookmarkItem,
  type ProgressRecord,
  type UpdateBookmarkPayload,
  type WordTiming,
} from '@/types'

const DEMO_FALLBACK_TEXT =
  'A leitura sincronizada transforma cada página em uma experiência imersiva de áudio e texto. ' +
  'Enquanto a narração avança, cada palavra é destacada com precisão para acompanhar seu ritmo natural de compreensão. ' +
  'Você pode tocar em qualquer palavra da página para saltar o áudio diretamente para aquele trecho, ' +
  'alternar entre a Folha Real do documento e o Texto Corrido adaptável, ajustar o tema visual entre Âmbar Sepia, Papel Claro e Dark Velvet, ' +
  'e criar marcações coloridas organizadas por conceito, ideia, dúvida ou ponto-chave. ' +
  'No modo foco, os controles recolhem discretamente para que toda a atenção permaneça na obra.'

function makeDemoWords(text: string): WordTiming[] {
  return (
    text.match(/\S+/g)?.map((p, idx) => ({
      p,
      i: Math.round(idx * 0.48 * 100) / 100,
      f: Math.round((idx * 0.48 + 0.42) * 100) / 100,
    })) ?? []
  )
}

export default function ReaderScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ id?: string | string[] }>()
  const bookId = Array.isArray(params.id) ? params.id[0] ?? null : params.id ?? null

  const hydrateReaderPrefs = useReaderStore((s) => s.hydrate)
  const theme = useReaderStore((s) => s.theme)
  const fontSize = useReaderStore((s) => s.fontSize)
  const lineHeight = useReaderStore((s) => s.lineHeight)
  const viewMode = useReaderStore((s) => s.viewMode)
  const setViewMode = useReaderStore((s) => s.setViewMode)

  const [isLoading, setIsLoading] = useState(true)
  const [title, setTitle] = useState('Carregando livro...')
  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [initialDuration, setInitialDuration] = useState<number | null>(null)
  const [initialListenedSeconds, setInitialListenedSeconds] = useState(0)
  const [words, setWords] = useState<WordTiming[]>([])

  const [currentPage, setCurrentPage] = useState(1)
  const [pdfTotalPages, setPdfTotalPages] = useState<number | null>(null)
  const [autoPausedOnImage, setAutoPausedOnImage] = useState(false)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [indexOpen, setIndexOpen] = useState(false)
  const [highlighterOpen, setHighlighterOpen] = useState(false)
  const [activePen, setActivePen] = useState<BookmarkCategoryId | null>(null)
  const [selectedBookmark, setSelectedBookmark] = useState<BookmarkItem | null>(null)
  const [bookmarkToast, setBookmarkToast] = useState<string | null>(null)
  const [recentlyBookmarked, setRecentlyBookmarked] = useState(false)

  const [focusMode, setFocusMode] = useState(false)
  const [focusChromeVisible, setFocusChromeVisible] = useState(true)
  const [resumeSeconds, setResumeSeconds] = useState<number | null>(null)

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoPausedOnImageRef = useRef(false)

  useEffect(() => {
    autoPausedOnImageRef.current = autoPausedOnImage
  }, [autoPausedOnImage])

  useEffect(() => {
    void hydrateReaderPrefs()
  }, [hydrateReaderPrefs])

  // Load book metadata, word-map JSON, and saved progress
  useEffect(() => {
    let cancelled = false

    async function loadBook() {
      setIsLoading(true)
      try {
        let book: BookRecord | null = null
        try {
          type BooksApiResponse =
            | BookRecord[]
            | { books?: BookRecord[]; book?: BookRecord | null }
            | null
          const rawBooks = await apiFetch<BooksApiResponse>('/api/books?all=1')
          const bookList: BookRecord[] = Array.isArray(rawBooks)
            ? rawBooks
            : Array.isArray(rawBooks?.books)
              ? rawBooks.books
              : rawBooks?.book
                ? [rawBooks.book]
                : []
          if (bookList.length > 0) {
            book = (bookId ? bookList.find((b) => b.id === bookId) : null) ?? bookList[0] ?? null
          }
          if (!book && bookId) {
            const singleRes = await apiFetch<BooksApiResponse>(
              `/api/books?id=${encodeURIComponent(bookId)}`
            )
            if (singleRes && !Array.isArray(singleRes) && singleRes.book) {
              book = singleRes.book
            }
          }
        } catch {
          // Offline / demo fallback handled below
        }

        if (cancelled) return

        if (book) {
          const resolvedAudio = resolveAssetUrl(book.audioUrl)
          const resolvedPdf = resolveAssetUrl(book.pdfUrl)
          const resolvedCover = resolveAssetUrl(book.coverUrl)
          const resolvedJson = resolveAssetUrl(book.jsonUrl)

          setTitle(book.name)
          setAudioUrl(resolvedAudio)
          setPdfUrl(resolvedPdf)
          setCoverUrl(resolvedCover)
          setInitialDuration(book.durationSeconds ?? null)

          if (!resolvedPdf) {
            setViewMode('text')
          }

          let loadedWords: WordTiming[] = []
          if (resolvedJson) {
            try {
              const res = await fetch(resolvedJson)
              if (res.ok) {
                const rawJson = (await res.json()) as unknown
                loadedWords = sanitizeWordMap(rawJson) ?? []
              }
            } catch {
              // Fallback to demo words if word map is unreachable
            }
          }

          if (cancelled) return
          const finalWords = loadedWords.length > 0 ? loadedWords : makeDemoWords(DEMO_FALLBACK_TEXT)
          setWords(finalWords)

          // Load saved progress (remote + local kv)
          let savedTime = 0
          let savedListened = 0
          try {
            type ProgressApiResponse =
              | ProgressRecord[]
              | { progress?: ProgressRecord[] | ProgressRecord | null; currentTime?: number; listenedSeconds?: number | null }
              | null
            const rawProgress = await apiFetch<ProgressApiResponse>(
              `/api/progress?bookId=${encodeURIComponent(book.id)}`
            ).catch(() => apiFetch<ProgressApiResponse>('/api/progress?all=1'))

            const progressList: ProgressRecord[] = Array.isArray(rawProgress)
              ? rawProgress
              : Array.isArray(rawProgress?.progress)
                ? rawProgress.progress
                : rawProgress?.progress
                  ? [rawProgress.progress]
                  : []

            const match = progressList.find(
              (p) => p.bookId === book.id || p.bookName === book.name
            )
            if (match) {
              savedTime = Math.max(0, match.currentTime || 0)
              savedListened = Math.max(0, match.listenedSeconds || 0)
            } else if (
              rawProgress &&
              !Array.isArray(rawProgress) &&
              typeof rawProgress.currentTime === 'number'
            ) {
              savedTime = Math.max(0, rawProgress.currentTime)
              savedListened = Math.max(0, rawProgress.listenedSeconds || 0)
            }
          } catch {
            // Check local kv fallback
            const key = `auditeca_progress_${(book.id || book.name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
            const localVal = Number(await kv.getItem(key))
            if (Number.isFinite(localVal) && localVal > 0) {
              savedTime = localVal
            }
          }

          if (!cancelled) {
            setInitialListenedSeconds(savedListened)
            const estDuration =
              book.durationSeconds ??
              (finalWords.length > 0 ? finalWords[finalWords.length - 1].f + 0.5 : 0)
            if (savedTime > 5 && (estDuration <= 0 || savedTime < estDuration - 5)) {
              setResumeSeconds(savedTime)
            }
          }
        } else {
          // Graceful offline/demo fallback
          setTitle('Auditeca · Leitura de Demonstração')
          setAudioUrl(null)
          setPdfUrl(null)
          setCoverUrl(null)
          setViewMode('text')
          setWords(makeDemoWords(DEMO_FALLBACK_TEXT))
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadBook()
    return () => {
      cancelled = true
    }
  }, [bookId, setViewMode])

  const isSheetMode = Boolean(pdfUrl && viewMode === 'sheet')

  const wordsPerPage = useMemo(
    () => Math.max(55, Math.round(115 - (fontSize - 16) * 3.2 - (lineHeight - 1.5) * 18)),
    [fontSize, lineHeight]
  )

  const textTotalPages = useMemo(
    () => Math.max(1, Math.ceil(words.length / wordsPerPage)),
    [words.length, wordsPerPage]
  )

  const totalPages = isSheetMode && pdfTotalPages ? pdfTotalPages : textTotalPages

  // Derived clamped page number during render (avoids setState in useEffect)
  const safeCurrentPage = Math.max(1, Math.min(totalPages, currentPage))

  const outlineItems = useMemo(() => generateFallbackOutline(totalPages), [totalPages])

  const activeChapterInfo = useMemo(
    () => findActiveChapterAndSection(outlineItems, safeCurrentPage),
    [outlineItems, safeCurrentPage]
  )

  const handleWordChange = useCallback(
    (wordIndex: number) => {
      if (autoPausedOnImageRef.current) return
      if (isSheetMode && pdfTotalPages && words.length > 0) {
        const estimatedPage = Math.max(
          1,
          Math.min(pdfTotalPages, Math.floor((wordIndex / words.length) * pdfTotalPages) + 1)
        )
        setCurrentPage((prev) => (prev === estimatedPage ? prev : estimatedPage))
      } else {
        const targetPage = Math.max(
          1,
          Math.min(textTotalPages, Math.floor(wordIndex / wordsPerPage) + 1)
        )
        setCurrentPage((prev) => (prev === targetPage ? prev : targetPage))
      }
    },
    [isSheetMode, pdfTotalPages, textTotalPages, words.length, wordsPerPage]
  )

  const handleDurationResolved = useCallback(
    (durationSeconds: number) => {
      if (!bookId || (initialDuration && initialDuration > 0)) return
      void apiFetch('/api/books', {
        method: 'PATCH',
        body: { bookId, durationSeconds: Math.round(durationSeconds) },
      }).catch(() => {})
    },
    [bookId, initialDuration]
  )

  const controller = useAudioController({
    bookId,
    title,
    coverUrl,
    audioUrl,
    words,
    initialDuration,
    initialListenedSeconds,
    onWordChange: handleWordChange,
    onDurationResolved: handleDurationResolved,
  })

  // Bookmarks hooks from @/features/bookmarks
  const { data: bookmarks = [] } = useBookmarks(bookId, title)
  const createBookmarkMutation = useCreateBookmark(bookId, title)
  const updateBookmarkMutation = useUpdateBookmark(bookId, title)
  const deleteBookmarkMutation = useDeleteBookmark(bookId, title)

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setBookmarkToast(msg)
    toastTimerRef.current = setTimeout(() => {
      setBookmarkToast(null)
      setRecentlyBookmarked(false)
    }, 2400)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  // Highlights formatted for TextPageCanvas and PdfPageCanvas
  const textHighlights = useMemo<TextHighlightRange[]>(() => {
    return bookmarks.map((b) => {
      const start = resolveBookmarkWordIndex(words, b)
      const end = b.endWordIndex != null ? Math.max(start, b.endWordIndex) : start
      const color = b.color || getCategoryConfig(b.category).color
      return { bookmark: b, start, end, color }
    })
  }, [bookmarks, words])

  const pdfHighlights = useMemo<PdfHighlightRange[]>(
    () =>
      textHighlights.map((h) => ({
        start: h.start,
        end: h.end,
        color: h.color,
        bookmarkId: h.bookmark.id,
      })),
    [textHighlights]
  )

  const activePenColor = useMemo(
    () => (activePen ? getCategoryConfig(activePen).color : null),
    [activePen]
  )

  const handleBackToLibrary = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    controller.saveProgressNow()
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace('/(tabs)')
    }
  }, [controller, router])

  const handleWordTap = useCallback(
    (wordIndex: number) => {
      setAutoPausedOnImage(false)
      controller.seekToWord(wordIndex, { forcePlay: true })
    },
    [controller]
  )

  const goToPage = useCallback(
    (nextPage: number, shouldSeek = true) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage))
      setCurrentPage(clamped)
      const wasPausedOnImage = autoPausedOnImageRef.current
      setAutoPausedOnImage(false)

      if (shouldSeek && words.length > 0) {
        const targetWordIdx = isSheetMode
          ? Math.min(words.length - 1, Math.floor(((clamped - 1) / Math.max(1, totalPages)) * words.length))
          : Math.min(words.length - 1, (clamped - 1) * wordsPerPage)
        controller.seekToWord(
          targetWordIdx,
          wasPausedOnImage ? { forcePlay: true } : { preservePause: true }
        )
      }
    },
    [controller, isSheetMode, totalPages, words.length, wordsPerPage]
  )

  const handleNextPage = useCallback(() => {
    if (safeCurrentPage < totalPages) {
      goToPage(safeCurrentPage + 1)
    }
  }, [goToPage, safeCurrentPage, totalPages])

  const handlePrevPage = useCallback(() => {
    if (safeCurrentPage > 1) {
      goToPage(safeCurrentPage - 1)
    }
  }, [goToPage, safeCurrentPage])

  const handleImageOnlyPage = useCallback(
    (_pageNum: number, isImageOnly: boolean) => {
      if (isImageOnly && useAudioStore.getState().playing) {
        controller.pause()
        setAutoPausedOnImage(true)
      } else if (!isImageOnly) {
        setAutoPausedOnImage(false)
      }
    },
    [controller]
  )

  const handleQuickBookmark = useCallback(async () => {
    if (createBookmarkMutation.isPending) return
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    const activeWordIdx = useAudioStore.getState().activeWordIndex
    const anchor = extractTextAnchor(words, activeWordIdx)
    const cat = getCategoryConfig(activePen ?? 'ponto-chave')

    try {
      await createBookmarkMutation.mutateAsync({
        bookId,
        bookName: title,
        chapter: activeChapterInfo.chapter,
        section: activeChapterInfo.section,
        pageNumber: safeCurrentPage,
        wordIndex: activeWordIdx,
        category: cat.id,
        color: cat.color,
        selectedText: anchor.selectedText || `Página ${safeCurrentPage}`,
        textPrefix: anchor.textPrefix,
        textSuffix: anchor.textSuffix,
        audioTimeSeconds: controller.getCurrentTime(),
      })
      setRecentlyBookmarked(true)
      showToast(
        activeChapterInfo.chapter
          ? `Salvo em ${activeChapterInfo.chapter}`
          : `Marcador salvo · pág. ${safeCurrentPage}`
      )
    } catch {
      showToast('Não foi possível salvar o marcador')
    }
  }, [
    activeChapterInfo.chapter,
    activeChapterInfo.section,
    activePen,
    bookId,
    controller,
    createBookmarkMutation,
    safeCurrentPage,
    showToast,
    title,
    words,
  ])

  const handleCreateHighlightRange = useCallback(
    async (startIdx: number, endIdx: number) => {
      const cat = getCategoryConfig(activePen ?? 'ponto-chave')
      const anchor = extractRangeAnchor(words, startIdx, endIdx)

      try {
        await createBookmarkMutation.mutateAsync({
          bookId,
          bookName: title,
          chapter: activeChapterInfo.chapter,
          section: activeChapterInfo.section,
          pageNumber: safeCurrentPage,
          wordIndex: startIdx,
          endWordIndex: endIdx,
          category: cat.id,
          color: cat.color,
          selectedText: anchor.selectedText || `Trecho na pág. ${safeCurrentPage}`,
          textPrefix: anchor.textPrefix,
          textSuffix: anchor.textSuffix,
          audioTimeSeconds: words[startIdx]?.i ?? controller.getCurrentTime(),
        })
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
        showToast(`Destaque "${cat.label}" salvo`)
      } catch {
        showToast('Erro ao salvar destaque')
      }
    },
    [
      activeChapterInfo.chapter,
      activeChapterInfo.section,
      activePen,
      bookId,
      controller,
      createBookmarkMutation,
      safeCurrentPage,
      showToast,
      title,
      words,
    ]
  )

  const handleSelectBookmark = useCallback(
    (bookmark: BookmarkItem) => {
      const targetWordIdx = resolveBookmarkWordIndex(words, bookmark)
      const targetTime =
        bookmark.audioTimeSeconds != null
          ? bookmark.audioTimeSeconds
          : (words[targetWordIdx]?.i ?? 0)

      controller.seekTo(targetTime, { preservePause: true })
      useAudioStore.getState().setActiveWordIndex(targetWordIdx)

      if (bookmark.pageNumber && bookmark.pageNumber >= 1) {
        setCurrentPage(Math.min(totalPages, bookmark.pageNumber))
      } else {
        setCurrentPage(
          Math.max(1, Math.min(totalPages, Math.floor(targetWordIdx / wordsPerPage) + 1))
        )
      }
      setIndexOpen(false)
      setSelectedBookmark(null)
    },
    [controller, totalPages, words, wordsPerPage]
  )

  const handleUpdateBookmark = useCallback(
    async (payload: UpdateBookmarkPayload) => {
      const updated = await updateBookmarkMutation.mutateAsync(payload)
      setSelectedBookmark(updated)
    },
    [updateBookmarkMutation]
  )

  const handleDeleteBookmark = useCallback(
    async (id: string) => {
      await deleteBookmarkMutation.mutateAsync(id)
      setSelectedBookmark((prev) => (prev?.id === id ? null : prev))
    },
    [deleteBookmarkMutation]
  )

  const handleToggleFocusMode = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    setFocusMode((prev) => {
      const next = !prev
      setFocusChromeVisible(!next)
      return next
    })
  }, [])

  const handleCanvasTap = useCallback(() => {
    if (!focusMode) return
    setFocusChromeVisible((prev) => !prev)
  }, [focusMode])

  const pageStartIndex = (safeCurrentPage - 1) * wordsPerPage
  const pageEndIndex = Math.min(words.length, pageStartIndex + wordsPerPage)
  const percentCompleted = totalPages > 0 ? Math.round((safeCurrentPage / totalPages) * 100) : 0
  const showChrome = !focusMode || focusChromeVisible
  const pageThemeTokens = readingThemes[theme]

  return (
    <SafeAreaView
      style={[
        styles.safeRoot,
        { backgroundColor: showChrome ? colors.background : pageThemeTokens.background },
      ]}
      edges={['top']}
    >
      <StatusBar
        barStyle={showChrome || theme === 'night' ? 'light-content' : 'dark-content'}
      />

      {/* Primary Header */}
      {showChrome ? (
        <View style={styles.header}>
          <Pressable
            onPress={handleBackToLibrary}
            accessibilityRole="button"
            accessibilityLabel="Voltar para biblioteca"
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <ChevronLeft size={22} color={colors.ink} />
          </Pressable>

          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>

          <View style={styles.headerActions}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                setIndexOpen(true)
              }}
              accessibilityRole="button"
              accessibilityLabel="Abrir índice e marcadores"
              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            >
              <List size={20} color={colors.ink} />
            </Pressable>

            {pdfUrl ? (
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  setViewMode(viewMode === 'sheet' ? 'text' : 'sheet')
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  viewMode === 'sheet'
                    ? 'Alternar para Texto Corrido'
                    : 'Alternar para Folha Real'
                }
                style={({ pressed }) => [
                  styles.iconBtn,
                  viewMode === 'sheet' && styles.iconBtnActive,
                  pressed && styles.pressed,
                ]}
              >
                {viewMode === 'sheet' ? (
                  <BookOpen size={19} color={colors.accent} />
                ) : (
                  <AlignLeft size={19} color={colors.ink} />
                )}
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                setSettingsOpen(true)
              }}
              accessibilityRole="button"
              accessibilityLabel="Configurações de leitura"
              style={({ pressed }) => [styles.aaBtn, pressed && styles.pressed]}
            >
              <Text style={styles.aaText}>Aa</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Subheader: Chapter, % completed, Focus Mode, Highlighter, Quick Bookmark */}
      {showChrome ? (
        <View style={styles.subheader}>
          <View style={styles.chapterMeta}>
            <Text style={styles.chapterText} numberOfLines={1}>
              {activeChapterInfo.chapter || `Página ${safeCurrentPage}`}
            </Text>
            <Text style={[styles.percentBadge, typography.tabularNums]}>
              {percentCompleted}%
            </Text>
          </View>

          <View style={styles.subActions}>
            <Pressable
              onPress={handleToggleFocusMode}
              accessibilityRole="button"
              accessibilityLabel={focusMode ? 'Sair do modo foco' : 'Ativar modo foco'}
              style={({ pressed }) => [
                styles.subIconBtn,
                focusMode && styles.iconBtnActive,
                pressed && styles.pressed,
              ]}
            >
              {focusMode ? (
                <Minimize2 size={18} color={colors.accent} />
              ) : (
                <Maximize2 size={18} color={colors.muted} />
              )}
            </Pressable>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                setHighlighterOpen((prev) => {
                  const next = !prev
                  if (!next) setActivePen(null)
                  return next
                })
              }}
              accessibilityRole="button"
              accessibilityLabel="Abrir marca-texto"
              style={({ pressed }) => [
                styles.subIconBtn,
                (highlighterOpen || activePen !== null) && styles.iconBtnActive,
                pressed && styles.pressed,
              ]}
            >
              <Highlighter
                size={18}
                color={activePenColor || (highlighterOpen ? colors.accent : colors.muted)}
              />
            </Pressable>

            <Pressable
              onPress={() => void handleQuickBookmark()}
              accessibilityRole="button"
              accessibilityLabel="Salvar marcador rápido"
              style={({ pressed }) => [
                styles.subIconBtn,
                recentlyBookmarked && styles.iconBtnActive,
                pressed && styles.pressed,
              ]}
            >
              {recentlyBookmarked ? (
                <BookmarkCheck size={18} color={colors.accent} />
              ) : (
                <Bookmark size={18} color={colors.muted} />
              )}
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Highlighter Bar */}
      {showChrome && highlighterOpen ? (
        <HighlighterBar activePen={activePen} onSelectPen={setActivePen} />
      ) : null}

      {/* Resume Prompt Banner */}
      {showChrome && resumeSeconds !== null ? (
        <ResumePromptBanner
          savedSeconds={resumeSeconds}
          onResume={() => {
            const target = resumeSeconds
            setResumeSeconds(null)
            controller.seekTo(target, { forcePlay: true })
          }}
          onStartFromBeginning={() => {
            setResumeSeconds(null)
            setCurrentPage(1)
            controller.seekTo(0, { forcePlay: true })
          }}
          onDismiss={() => setResumeSeconds(null)}
        />
      ) : null}

      {/* Bookmark feedback toast */}
      {bookmarkToast ? (
        <View style={styles.toastWrap} pointerEvents="none">
          <View style={styles.toastPill}>
            <BookmarkCheck size={14} color={colors.accent} />
            <Text style={styles.toastText}>{bookmarkToast}</Text>
          </View>
        </View>
      ) : null}

      {/* Main Reading Canvas */}
      <View style={styles.canvasWrap}>
        {isLoading ? (
          <View style={[styles.loadingState, { backgroundColor: pageThemeTokens.background }]}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={[styles.loadingLabel, { color: pageThemeTokens.muted }]}>
              Sincronizando texto e áudio...
            </Text>
          </View>
        ) : isSheetMode && pdfUrl ? (
          <PdfPageCanvas
            pdfUrl={pdfUrl}
            words={words}
            pageNumber={safeCurrentPage}
            totalPages={totalPages}
            highlights={pdfHighlights}
            activePenColor={activePenColor}
            autoPausedOnImage={autoPausedOnImage}
            onWordTap={handleWordTap}
            onPageCount={(num) => setPdfTotalPages(num)}
            onImageOnlyPage={handleImageOnlyPage}
            onCreateHighlightRange={(s, e) => void handleCreateHighlightRange(s, e)}
            onNextPage={handleNextPage}
            onPrevPage={handlePrevPage}
            onCanvasTap={handleCanvasTap}
          />
        ) : (
          <TextPageCanvas
            words={words}
            pageStartIndex={pageStartIndex}
            pageEndIndex={pageEndIndex}
            pageNumber={safeCurrentPage}
            totalPages={textTotalPages}
            highlights={textHighlights}
            activePenColor={activePenColor}
            onWordTap={handleWordTap}
            onCreateHighlightRange={(s, e) => void handleCreateHighlightRange(s, e)}
            onBookmarkTap={(bm) => setSelectedBookmark(bm)}
            onNextPage={handleNextPage}
            onPrevPage={handlePrevPage}
            onCanvasTap={handleCanvasTap}
          />
        )}
      </View>

      {/* Bottom Ergonomic Audio Player Dock */}
      <AudioPlayerDock
        onTogglePlay={controller.togglePlayback}
        onSeek={(sec) => controller.seekTo(sec, { preservePause: !useAudioStore.getState().playing })}
        onSkip={controller.skip}
        onCycleSpeed={controller.cycleSpeed}
        onCycleSleepTimer={controller.cycleSleepTimer}
        focusMode={focusMode}
        collapsed={focusMode && !focusChromeVisible}
        onToggleCollapse={() => setFocusChromeVisible((prev) => !prev)}
        subtitle={activeChapterInfo.chapter || title}
      />

      {/* Reading Settings Bottom Sheet */}
      <ReadingSettingsSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        hasPdf={Boolean(pdfUrl)}
      />

      {/* Book Index & Bookmarks Sheet */}
      <BookIndexSheet
        visible={indexOpen}
        onClose={() => setIndexOpen(false)}
        items={outlineItems}
        currentPage={safeCurrentPage}
        totalPages={totalPages}
        onSelectPage={(pageNum) => {
          goToPage(pageNum)
          setIndexOpen(false)
        }}
        bookmarks={bookmarks}
        onSelectBookmark={handleSelectBookmark}
        onDeleteBookmark={handleDeleteBookmark}
        isDeletingBookmarkId={
          deleteBookmarkMutation.isPending ? deleteBookmarkMutation.variables ?? null : null
        }
      />

      {/* Bookmark Detail Sheet */}
      <BookmarkDetailSheet
        bookmark={selectedBookmark}
        onClose={() => setSelectedBookmark(null)}
        onGoToBookmark={handleSelectBookmark}
        onUpdateBookmark={handleUpdateBookmark}
        onDeleteBookmark={handleDeleteBookmark}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
    gap: spacing.xs,
  },
  headerTitle: {
    flex: 1,
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.md,
    marginHorizontal: spacing.xs,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  iconBtn: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    backgroundColor: colors.accentMuted,
  },
  aaBtn: {
    minWidth: touchTargets.minIOS,
    height: touchTargets.minIOS,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aaText: {
    color: colors.accent,
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.md,
  },
  subheader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.xxs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
    minHeight: touchTargets.minIOS,
  },
  chapterMeta: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginRight: spacing.sm,
  },
  chapterText: {
    flexShrink: 1,
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  percentBadge: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    backgroundColor: colors.accentMuted,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  subActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  subIconBtn: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastWrap: {
    position: 'absolute',
    top: 112,
    left: spacing.base,
    right: spacing.base,
    zIndex: 40,
    alignItems: 'center',
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.accent,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
  },
  toastText: {
    color: colors.ink,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  canvasWrap: {
    flex: 1,
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.72,
  },
})
