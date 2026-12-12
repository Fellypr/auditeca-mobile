import React, { useMemo } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View, type ListRenderItem } from 'react-native'
import * as Haptics from 'expo-haptics'
import { ArrowRight, Plus } from 'lucide-react-native'
import { ProgressBar } from '@/shared/components'
import { colors, radii, spacing, typography } from '@/shared/theme/tokens'
import type { DashboardBook } from '@/types'
import { BookCover } from './BookCover'

export interface BookShelfCarouselProps {
  books: DashboardBook[]
  selectedBookId?: string | null
  onSelectBook: (bookId: string) => void
  onAddBook: () => void
}

type ShelfItem =
  | { type: 'book'; book: DashboardBook }
  | { type: 'add'; id: string }

const CARD_WIDTH = 176
const CARD_GAP = spacing.md
const SNAP_INTERVAL = CARD_WIDTH + CARD_GAP

function ShelfSeparator() {
  return <View style={styles.separator} />
}

export function BookShelfCarousel({
  books,
  selectedBookId,
  onSelectBook,
  onAddBook,
}: BookShelfCarouselProps) {
  const items = useMemo<ShelfItem[]>(() => {
    const bookItems: ShelfItem[] = books.map((book) => ({ type: 'book', book }))
    return [...bookItems, { type: 'add', id: '__add_new_book__' }]
  }, [books])

  if (books.length === 0) return null

  const renderItem: ListRenderItem<ShelfItem> = ({ item }) => {
    if (item.type === 'add') {
      return (
        <Pressable
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
            onAddBook()
          }}
          accessibilityRole="button"
          accessibilityLabel="Adicionar novo livro"
          style={({ pressed }) => [
            styles.card,
            styles.addCard,
            pressed && styles.cardPressed,
          ]}
        >
          <View style={styles.addIconCircle}>
            <Plus size={24} color={colors.accent} />
          </View>
          <Text style={styles.addTitle}>Adicionar novo livro</Text>
          <Text style={styles.addSubtitle}>
            Amplie sua jornada de conhecimento.
          </Text>
        </Pressable>
      )
    }

    const { book } = item
    const isSelected = book.id === selectedBookId
    const percent = Math.max(0, Math.min(100, Math.round(book.progressPercent ?? 0)))
    const isProcessing = book.status === 'processando'
    const hasParts =
      typeof book.completedParts === 'number' &&
      typeof book.totalParts === 'number' &&
      book.totalParts > 0

    return (
      <Pressable
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {})
          onSelectBook(book.id)
        }}
        accessibilityRole="button"
        accessibilityLabel={`Livro ${book.name}${isSelected ? ', selecionado' : ''}`}
        accessibilityState={{ selected: isSelected }}
        style={({ pressed }) => [
          styles.card,
          isSelected && styles.cardSelected,
          pressed && styles.cardPressed,
        ]}
      >
        <View style={styles.coverArea}>
          <BookCover name={book.name} coverUrl={book.coverUrl} size="lg" width={96} height={142} />
        </View>

        <View style={styles.footerArea}>
          <Text style={styles.bookTitle} numberOfLines={2}>
            {book.name}
          </Text>

          {isProcessing ? (
            <View style={styles.processingRow}>
              <View style={styles.processingBadge}>
                <View style={styles.processingDot} />
                <Text style={styles.processingText} numberOfLines={1}>
                  {hasParts
                    ? `Gerando (${book.completedParts}/${book.totalParts})`
                    : 'Gerando áudio...'}
                </Text>
              </View>
              <ArrowRight size={15} color={colors.muted} />
            </View>
          ) : (
            <View style={styles.progressRow}>
              <View style={styles.progressBarWrap}>
                <ProgressBar
                  progress={percent}
                  height={4}
                  color={colors.accent}
                  trackColor={colors.borderStrong}
                />
              </View>
              <Text
                style={[
                  styles.percentLabel,
                  typography.tabularNums,
                  (isSelected || percent > 0) && styles.percentLabelActive,
                ]}
              >
                {percent}%
              </Text>
              <ArrowRight
                size={15}
                color={isSelected ? colors.accent : colors.muted}
              />
            </View>
          )}
        </View>
      </Pressable>
    )
  }

  return (
    <FlatList
      horizontal
      data={items}
      keyExtractor={(item) => (item.type === 'book' ? item.book.id : item.id)}
      renderItem={renderItem}
      showsHorizontalScrollIndicator={false}
      snapToInterval={SNAP_INTERVAL}
      snapToAlignment="start"
      decelerationRate="fast"
      contentContainerStyle={styles.listContent}
      ItemSeparatorComponent={ShelfSeparator}
    />
  )
}

const styles = StyleSheet.create({
  listContent: {
    paddingVertical: spacing.xs,
  },
  separator: {
    width: CARD_GAP,
  },
  card: {
    width: CARD_WIDTH,
    height: 248,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: spacing.md,
    justifyContent: 'space-between',
  },
  cardSelected: {
    borderColor: colors.accent,
    borderWidth: 1.5,
    backgroundColor: colors.elevated,
  },
  cardPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
  coverArea: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xs,
  },
  footerArea: {
    gap: spacing.sm,
  },
  bookTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    lineHeight: 18,
    minHeight: 36,
    color: colors.ink,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  progressBarWrap: {
    flex: 1,
  },
  percentLabel: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
    fontWeight: '500',
  },
  percentLabelActive: {
    color: colors.accent,
    fontWeight: '600',
  },
  processingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  processingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  processingDot: {
    width: 6,
    height: 6,
    borderRadius: radii.full,
    backgroundColor: colors.warning,
  },
  processingText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.warning,
    flexShrink: 1,
  },
  addCard: {
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.base,
    gap: spacing.sm,
  },
  addIconCircle: {
    width: 48,
    height: 48,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  addTitle: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    color: colors.ink,
    textAlign: 'center',
  },
  addSubtitle: {
    fontSize: typography.sizes.xs,
    lineHeight: 17,
    color: colors.muted,
    textAlign: 'center',
  },
})
