import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import * as Haptics from 'expo-haptics'
import { ChevronLeft, ChevronRight, Highlighter } from 'lucide-react-native'
import { useAudioStore } from '@/features/audio/store'
import type { SelectionWordRange } from '@/features/ai/types'
import {
  colors,
  radii,
  readingThemes,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import type { BookmarkItem, HighlightStyle, ReadingTheme, WordTiming } from '@/types'
import { useReaderStore, type ReaderFontFamily } from '../store'

export interface TextHighlightRange {
  bookmark: BookmarkItem
  start: number
  end: number
  color: string
}

export interface TextPageCanvasProps {
  words: WordTiming[]
  pageStartIndex: number
  pageEndIndex: number
  pageNumber: number
  totalPages: number
  highlights: TextHighlightRange[]
  activePenColor: string | null
  aiSelectionRange?: SelectionWordRange | null
  onWordTap: (wordIndex: number) => void
  onWordLongPressForAi?: (wordIndex: number) => void
  onExtendAiSelection?: (wordIndex: number) => void
  onCreateHighlightRange: (startIndex: number, endIndex: number) => void
  onBookmarkTap: (bookmark: BookmarkItem) => void
  onNextPage: () => void
  onPrevPage: () => void
  onCanvasTap?: () => void
}

function resolveFontFamily(font: ReaderFontFamily): string | undefined {
  switch (font) {
    case 'Georgia':
      return typography.fontSerif
    case 'RobotoSlab':
      return typography.fontBrandRegular
    case 'Monospace':
      return typography.fontMono
    case 'System':
    default:
      return typography.fontSans
  }
}

function getActiveWordStyle(
  highlight: HighlightStyle,
  themeTokens: (typeof readingThemes)[ReadingTheme]
): TextStyle {
  if (highlight === 'underline') {
    return {
      textDecorationLine: 'underline',
      textDecorationColor: themeTokens.activeWordUnderline,
      backgroundColor: 'rgba(224, 159, 76, 0.14)',
      color: themeTokens.activeWordText,
      fontWeight: '600',
    }
  }
  if (highlight === 'focus') {
    return {
      backgroundColor: 'rgba(224, 159, 76, 0.42)',
      color: themeTokens.activeWordText,
      fontWeight: '700',
    }
  }
  // 'blue' default
  return {
    backgroundColor: 'rgba(56, 130, 199, 0.28)',
    color: themeTokens.activeWordText,
    fontWeight: '600',
  }
}

export const TextPageCanvas = React.memo(function TextPageCanvas({
  words,
  pageStartIndex,
  pageEndIndex,
  pageNumber,
  totalPages,
  highlights,
  activePenColor,
  aiSelectionRange,
  onWordTap,
  onWordLongPressForAi,
  onExtendAiSelection,
  onCreateHighlightRange,
  onBookmarkTap,
  onNextPage,
  onPrevPage,
  onCanvasTap,
}: TextPageCanvasProps) {
  // Atomic selector: re-renders ONLY when discrete spoken word changes (not on 160ms time ticks!)
  const activeWordIndex = useAudioStore((s) => s.activeWordIndex)

  const theme = useReaderStore((s) => s.theme)
  const font = useReaderStore((s) => s.font)
  const fontSize = useReaderStore((s) => s.fontSize)
  const lineHeight = useReaderStore((s) => s.lineHeight)
  const highlightStyle = useReaderStore((s) => s.highlight)

  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const [pendingStartIndex, setPendingStartIndex] = useState<number | null>(null)

  // Always start at the top when turning to a new page
  useEffect(() => {
    scrollViewRef.current?.scrollTo({ y: 0, animated: false })
  }, [pageNumber])

  const themeTokens = readingThemes[theme]
  const fontFamily = resolveFontFamily(font)

  const pageWords = useMemo(
    () => words.slice(pageStartIndex, pageEndIndex),
    [words, pageStartIndex, pageEndIndex]
  )

  const activeStyle = useMemo(
    () => getActiveWordStyle(highlightStyle, themeTokens),
    [highlightStyle, themeTokens]
  )

  // Map wordIndex -> highlight for O(1) lookup during render
  const highlightMap = useMemo(() => {
    const map = new Map<number, TextHighlightRange>()
    for (const h of highlights) {
      if (h.end < pageStartIndex || h.start >= pageEndIndex) continue
      const from = Math.max(h.start, pageStartIndex)
      const to = Math.min(h.end, pageEndIndex - 1)
      for (let i = from; i <= to; i++) {
        map.set(i, h)
      }
    }
    return map
  }, [highlights, pageStartIndex, pageEndIndex])

  const handleWordPress = useCallback(
    (globalIdx: number) => {
      if (activePenColor) {
        void Haptics.selectionAsync().catch(() => {})
        if (pendingStartIndex === null) {
          setPendingStartIndex(globalIdx)
        } else {
          const start = Math.min(pendingStartIndex, globalIdx)
          const end = Math.max(pendingStartIndex, globalIdx)
          setPendingStartIndex(null)
          onCreateHighlightRange(start, end)
        }
        return
      }

      if (pendingStartIndex !== null) {
        const start = Math.min(pendingStartIndex, globalIdx)
        const end = Math.max(pendingStartIndex, globalIdx)
        setPendingStartIndex(null)
        onCreateHighlightRange(start, end)
        return
      }

      if (aiSelectionRange && onExtendAiSelection) {
        void Haptics.selectionAsync().catch(() => {})
        onExtendAiSelection(globalIdx)
        return
      }

      const saved = highlightMap.get(globalIdx)
      if (saved && globalIdx !== activeWordIndex) {
        onBookmarkTap(saved.bookmark)
        return
      }

      void Haptics.selectionAsync().catch(() => {})
      onWordTap(globalIdx)
    },
    [
      activePenColor,
      activeWordIndex,
      aiSelectionRange,
      highlightMap,
      onBookmarkTap,
      onCreateHighlightRange,
      onExtendAiSelection,
      onWordTap,
      pendingStartIndex,
    ]
  )

  const handleWordLongPress = useCallback(
    (globalIdx: number) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
      if (!activePenColor && onWordLongPressForAi) {
        setPendingStartIndex(null)
        onWordLongPressForAi(globalIdx)
        return
      }
      setPendingStartIndex(globalIdx)
    },
    [activePenColor, onWordLongPressForAi]
  )

  // Safe horizontal swipe gesture: avoids iOS edge-back conflict by ignoring gestures starting < 28pt from left edge
  const swipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX([-28, 28])
        .failOffsetY([-22, 22])
        .onEnd((e) => {
          if (Platform.OS === 'ios' && e.x - e.translationX < 28) {
            return
          }
          if (e.translationX < -48 && pageNumber < totalPages) {
            void Haptics.selectionAsync().catch(() => {})
            onNextPage()
          } else if (e.translationX > 48 && pageNumber > 1) {
            void Haptics.selectionAsync().catch(() => {})
            onPrevPage()
          }
        }),
    [onNextPage, onPrevPage, pageNumber, totalPages]
  )

  const computedLineHeight = Math.round(fontSize * lineHeight)

  return (
    <GestureDetector gesture={swipeGesture}>
      <View style={[styles.container, { backgroundColor: themeTokens.background }]}>
        {activePenColor || pendingStartIndex !== null ? (
          <View style={styles.selectionBanner}>
            <Highlighter size={14} color={activePenColor || colors.accent} />
            <Text style={styles.selectionBannerText}>
              {pendingStartIndex === null
                ? 'Toque na palavra inicial do destaque'
                : 'Agora toque na palavra final para salvar o destaque'}
            </Text>
            {pendingStartIndex !== null ? (
              <Pressable
                onPress={() => setPendingStartIndex(null)}
                accessibilityRole="button"
                accessibilityLabel="Cancelar seleção"
                style={styles.cancelSelectionBtn}
              >
                <Text style={styles.cancelSelectionText}>Cancelar</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <ScrollView
          ref={scrollViewRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Pressable onPress={onCanvasTap} style={styles.pagePressArea}>
            <Text
              style={[
                styles.paragraph,
                {
                  color: themeTokens.text,
                  fontSize,
                  lineHeight: computedLineHeight,
                  fontFamily,
                },
              ]}
            >
              {pageWords.map((word, idx) => {
                const globalIdx = pageStartIndex + idx
                const isActive = globalIdx === activeWordIndex
                const isPendingStart = pendingStartIndex === globalIdx
                const isAiSelected = Boolean(
                  aiSelectionRange &&
                    globalIdx >= aiSelectionRange.start &&
                    globalIdx <= aiSelectionRange.end
                )
                const saved = highlightMap.get(globalIdx)

                const wordStyle: TextStyle[] = []
                if (saved && !isActive) {
                  wordStyle.push({
                    backgroundColor:
                      theme === 'night' ? `${saved.color}48` : `${saved.color}40`,
                  })
                }
                if (isAiSelected) {
                  wordStyle.push({
                    backgroundColor:
                      theme === 'night'
                        ? 'rgba(224, 159, 76, 0.34)'
                        : 'rgba(224, 159, 76, 0.28)',
                    textDecorationLine: 'underline',
                    textDecorationColor: colors.accent,
                  })
                }
                if (isPendingStart) {
                  wordStyle.push({
                    backgroundColor: activePenColor
                      ? `${activePenColor}66`
                      : 'rgba(224, 159, 76, 0.5)',
                    fontWeight: '700',
                  })
                }
                if (isActive) {
                  wordStyle.push(activeStyle)
                }

                return (
                  <Text
                    key={globalIdx}
                    onPress={() => handleWordPress(globalIdx)}
                    onLongPress={() => handleWordLongPress(globalIdx)}
                    suppressHighlighting
                    style={wordStyle.length > 0 ? wordStyle : undefined}
                  >
                    {word.p}
                    {idx < pageWords.length - 1 ? ' ' : ''}
                  </Text>
                )
              })}
            </Text>
          </Pressable>
        </ScrollView>

        {/* Page navigation footer inside the page */}
        <View style={[styles.pageFooter, { borderTopColor: themeTokens.border }]}>
          <Pressable
            onPress={onPrevPage}
            disabled={pageNumber <= 1}
            accessibilityRole="button"
            accessibilityLabel="Página anterior"
            style={({ pressed }) => [
              styles.pageNavBtn,
              pageNumber <= 1 && styles.pageNavDisabled,
              pressed && styles.pressed,
            ]}
          >
            <ChevronLeft size={18} color={themeTokens.muted} />
            <Text style={[styles.pageNavText, { color: themeTokens.muted }]}>Anterior</Text>
          </Pressable>

          <Text
            style={[
              styles.pageCounter,
              { color: themeTokens.muted },
              typography.tabularNums,
            ]}
          >
            Página {pageNumber} de {Math.max(1, totalPages)}
          </Text>

          <Pressable
            onPress={onNextPage}
            disabled={pageNumber >= totalPages}
            accessibilityRole="button"
            accessibilityLabel="Próxima página"
            style={({ pressed }) => [
              styles.pageNavBtn,
              pageNumber >= totalPages && styles.pageNavDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.pageNavText, { color: themeTokens.muted }]}>Próxima</Text>
            <ChevronRight size={18} color={themeTokens.muted} />
          </Pressable>
        </View>
      </View>
    </GestureDetector>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  selectionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.elevated,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  selectionBannerText: {
    flex: 1,
    color: colors.ink,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  cancelSelectionBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
  },
  cancelSelectionText: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
    flexGrow: 1,
  },
  pagePressArea: {
    flex: 1,
  },
  paragraph: {
    textAlign: 'left',
  },
  pageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    minHeight: touchTargets.minIOS,
  },
  pageNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.sm,
    gap: 2,
  },
  pageNavDisabled: {
    opacity: 0.3,
  },
  pageNavText: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  pageCounter: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.65,
  },
})
