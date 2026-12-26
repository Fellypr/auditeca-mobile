import React, { useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Trash2,
} from 'lucide-react-native'
import { BottomSheetModal, ProgressBar } from '@/shared/components'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatClock } from '@/shared/utils/format'
import { getCategoryConfig, type BookIndexItem, type BookmarkItem } from '@/types'

export interface BookIndexSheetProps {
  visible: boolean
  onClose: () => void
  items: BookIndexItem[]
  hasRealChapters?: boolean
  currentPage: number
  activeWordIndex?: number
  totalPages: number
  onSelectPage: (pageNumber: number, wordIndex?: number) => void
  bookmarks?: BookmarkItem[]
  onSelectBookmark?: (bookmark: BookmarkItem) => void
  onDeleteBookmark?: (id: string) => void | Promise<void>
  isDeletingBookmarkId?: string | null
  initialTab?: 'chapters' | 'bookmarks'
}

function formatBookmarkDate(dateInput: string | Date | undefined): string {
  if (!dateInput) return ''
  try {
    const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
    if (Number.isNaN(d.getTime())) return ''
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d)
  } catch {
    return ''
  }
}

export function BookIndexSheet({
  visible,
  onClose,
  items,
  hasRealChapters = true,
  currentPage,
  activeWordIndex,
  totalPages,
  onSelectPage,
  bookmarks = [],
  onSelectBookmark,
  onDeleteBookmark,
  isDeletingBookmarkId = null,
  initialTab = 'chapters',
}: BookIndexSheetProps) {
  const [tabOverride, setTabOverride] = useState<'chapters' | 'bookmarks' | null>(null)
  const activeTab = tabOverride ?? initialTab

  const [toggledIds, setToggledIds] = useState<Record<string, boolean>>({})

  // Reverse scan handles multiple chapters on the same page cleanly
  const activeChapterId = useMemo(() => {
    if (
      typeof activeWordIndex === 'number' &&
      Number.isFinite(activeWordIndex) &&
      items.some((it) => typeof it.wordIndex === 'number')
    ) {
      for (let i = items.length - 1; i >= 0; i--) {
        const cur = items[i]
        if (typeof cur.wordIndex === 'number' && activeWordIndex >= cur.wordIndex) {
          return cur.id
        }
      }
      return items[0]?.id
    }

    for (let i = items.length - 1; i >= 0; i--) {
      if (currentPage >= items[i].pageNumber) {
        return items[i].id
      }
    }
    return items[0]?.id
  }, [activeWordIndex, currentPage, items])

  const isChapterExpanded = (id: string) => {
    if (id in toggledIds) return toggledIds[id]
    return id === activeChapterId
  }

  const toggleExpand = (id: string) => {
    void Haptics.selectionAsync().catch(() => {})
    setToggledIds((prev) => ({
      ...prev,
      [id]: !(id in prev ? prev[id] : id === activeChapterId),
    }))
  }

  const handleClose = () => {
    setTabOverride(null)
    onClose()
  }

  const handleSelectChapterPage = (pageNumber: number, item?: BookIndexItem) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    if (item?.items && item.items.length > 0 && !isChapterExpanded(item.id)) {
      setToggledIds((prev) => ({ ...prev, [item.id]: true }))
    }
    onSelectPage(pageNumber, item?.wordIndex)
    handleClose()
  }

  const progressPercent =
    totalPages > 0
      ? Math.min(100, Math.max(0, Math.round((currentPage / totalPages) * 100)))
      : 0

  return (
    <BottomSheetModal
      visible={visible}
      onClose={handleClose}
      title={activeTab === 'chapters' ? 'Índice do livro' : 'Marcadores salvos'}
      subtitle={
        activeTab === 'chapters'
          ? hasRealChapters
            ? 'Capítulos e seções'
            : 'Faixas de páginas'
          : `${bookmarks.length} ${bookmarks.length === 1 ? 'ponto marcado' : 'pontos marcados'}`
      }
      maxHeight="84%"
      scrollable={false}
      contentStyle={styles.sheetBody}
    >
      {/* Segmented Tabs */}
      <View style={styles.tabRow}>
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {})
            setTabOverride('chapters')
          }}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'chapters' }}
          style={[styles.tabButton, activeTab === 'chapters' && styles.tabButtonActive]}
        >
          <FileText
            size={15}
            color={activeTab === 'chapters' ? colors.accent : colors.muted}
          />
          <Text
            style={[styles.tabText, activeTab === 'chapters' && styles.tabTextActive]}
          >
            {hasRealChapters ? 'Capítulos' : 'Páginas'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {})
            setTabOverride('bookmarks')
          }}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'bookmarks' }}
          style={[styles.tabButton, activeTab === 'bookmarks' && styles.tabButtonActive]}
        >
          <Bookmark
            size={15}
            color={activeTab === 'bookmarks' ? colors.accent : colors.muted}
          />
          <Text
            style={[styles.tabText, activeTab === 'bookmarks' && styles.tabTextActive]}
          >
            Marcadores ({bookmarks.length})
          </Text>
        </Pressable>
      </View>

      {/* Main Scrollable Content */}
      <ScrollView
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {activeTab === 'chapters' ? (
          <>
            <Text style={styles.sectionEyebrow}>EM LEITURA</Text>
            {items.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>
                  {hasRealChapters ? 'Nenhum capítulo encontrado.' : 'Nenhuma página encontrada.'}
                </Text>
              </View>
            ) : (
              items.map((item) => {
                const hasChildren = Boolean(item.items && item.items.length > 0)
                const isExpanded = isChapterExpanded(item.id)
                const isActive = activeChapterId === item.id

                let activeChildId: string | null = null
                if (isActive && hasChildren && item.items) {
                  if (
                    typeof activeWordIndex === 'number' &&
                    Number.isFinite(activeWordIndex) &&
                    item.items.some((s) => typeof s.wordIndex === 'number')
                  ) {
                    for (let c = item.items.length - 1; c >= 0; c--) {
                      const child = item.items[c]
                      if (typeof child.wordIndex === 'number' && activeWordIndex >= child.wordIndex) {
                        activeChildId = child.id
                        break
                      }
                    }
                  } else {
                    for (let c = item.items.length - 1; c >= 0; c--) {
                      if (currentPage >= item.items[c].pageNumber) {
                        activeChildId = item.items[c].id
                        break
                      }
                    }
                  }
                }

                const isParentHighlight = isActive && !activeChildId

                return (
                  <View key={item.id} style={styles.chapterGroup}>
                    <View
                      style={[
                        styles.chapterRow,
                        isParentHighlight && styles.chapterRowActive,
                      ]}
                    >
                      {isParentHighlight ? <View style={styles.activeIndicatorBar} /> : null}

                      {hasChildren ? (
                        <Pressable
                          onPress={() => toggleExpand(item.id)}
                          accessibilityRole="button"
                          accessibilityLabel={isExpanded ? 'Recolher seção' : 'Expandir seção'}
                          style={styles.chevronButton}
                        >
                          {isExpanded ? (
                            <ChevronDown size={16} color={colors.muted} />
                          ) : (
                            <ChevronRight size={16} color={colors.muted} />
                          )}
                        </Pressable>
                      ) : (
                        <View style={styles.chevronSpacer} />
                      )}

                      <Pressable
                        onPress={() => handleSelectChapterPage(item.pageNumber, item)}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.title}, página ${item.pageNumber}`}
                        style={({ pressed }) => [
                          styles.chapterPressArea,
                          pressed && styles.rowPressed,
                        ]}
                      >
                        <View style={styles.chapterTitleWrap}>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.chapterTitle,
                              isParentHighlight && styles.chapterTitleActive,
                            ]}
                          >
                            {item.title}
                          </Text>
                          {isParentHighlight ? (
                            <Text style={styles.readingNowLabel}>Lendo agora</Text>
                          ) : null}
                        </View>
                        <Text style={[styles.pageBadge, typography.tabularNums]}>
                          p. {item.pageNumber}
                        </Text>
                      </Pressable>
                    </View>

                    {hasChildren && isExpanded && item.items ? (
                      <View style={styles.subList}>
                        {item.items.map((sub) => {
                          const isSubActive = activeChildId === sub.id
                          return (
                            <Pressable
                              key={sub.id}
                              onPress={() => handleSelectChapterPage(sub.pageNumber, sub)}
                              accessibilityRole="button"
                              accessibilityLabel={`${sub.title}, página ${sub.pageNumber}`}
                              style={({ pressed }) => [
                                styles.subRow,
                                isSubActive && styles.chapterRowActive,
                                pressed && styles.rowPressed,
                              ]}
                            >
                              {isSubActive ? <View style={styles.activeIndicatorBar} /> : null}
                              <View style={styles.chapterTitleWrap}>
                                <Text
                                  numberOfLines={1}
                                  style={[
                                    styles.subTitle,
                                    isSubActive && styles.chapterTitleActive,
                                  ]}
                                >
                                  {sub.title}
                                </Text>
                                {isSubActive ? (
                                  <Text style={styles.readingNowLabel}>Lendo agora</Text>
                                ) : null}
                              </View>
                              <Text style={[styles.pageBadge, typography.tabularNums]}>
                                p. {sub.pageNumber}
                              </Text>
                            </Pressable>
                          )
                        })}
                      </View>
                    ) : null}
                  </View>
                )
              })
            )}
          </>
        ) : bookmarks.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIconWrap}>
              <Bookmark size={28} color={colors.subtle} />
            </View>
            <Text style={styles.emptyTitle}>Nenhum marcador criado ainda.</Text>
            <Text style={styles.emptySubtitle}>
              Use o marca-texto ou toque no ícone de marcador durante a leitura para guardar trechos importantes.
            </Text>
          </View>
        ) : (
          bookmarks.map((bm) => {
            const audioTimeStr =
              typeof bm.audioTimeSeconds === 'number' && Number.isFinite(bm.audioTimeSeconds)
                ? formatClock(bm.audioTimeSeconds)
                : null
            const dateStr = formatBookmarkDate(bm.createdAt)
            const isDeleting = isDeletingBookmarkId === bm.id
            const cat = getCategoryConfig(bm.category)
            const markerColor = bm.color || cat.color

            return (
              <Pressable
                key={bm.id}
                onPress={() => {
                  if (onSelectBookmark && !isDeleting) {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
                    onSelectBookmark(bm)
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={`Marcador ${bm.title || cat.label}: ${bm.selectedText}`}
                style={({ pressed }) => [
                  styles.bookmarkCard,
                  pressed && !isDeleting && styles.rowPressed,
                ]}
              >
                <View style={styles.bookmarkCardHeader}>
                  <View style={styles.bookmarkTitleWrap}>
                    <View style={styles.categoryRow}>
                      <View
                        style={[styles.categoryDot, { backgroundColor: markerColor }]}
                      />
                      <Text style={[styles.categoryLabel, { color: markerColor }]}>
                        {cat.label}
                      </Text>
                    </View>
                    <Text numberOfLines={1} style={styles.bookmarkTitle}>
                      {bm.title || bm.chapter || 'Marcador'}
                    </Text>
                  </View>

                  {onDeleteBookmark ? (
                    <Pressable
                      onPress={() => {
                        if (isDeleting) return
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
                        void onDeleteBookmark(bm.id)
                      }}
                      disabled={isDeleting}
                      accessibilityRole="button"
                      accessibilityLabel="Excluir marcador"
                      style={({ pressed }) => [
                        styles.deleteButton,
                        pressed && styles.deleteButtonPressed,
                      ]}
                    >
                      {isDeleting ? (
                        <ActivityIndicator size="small" color={colors.accent} />
                      ) : (
                        <Trash2 size={16} color={colors.muted} />
                      )}
                    </Pressable>
                  ) : null}
                </View>

                <View style={[styles.quoteBox, { borderLeftColor: markerColor }]}>
                  <Text numberOfLines={2} style={styles.quoteText}>
                    “{bm.selectedText}”
                  </Text>
                </View>

                <View style={styles.bookmarkMetaRow}>
                  {bm.pageNumber ? (
                    <Text style={[styles.metaText, typography.tabularNums]}>
                      p. {bm.pageNumber}
                    </Text>
                  ) : null}
                  {audioTimeStr ? (
                    <View style={styles.audioTimeBadge}>
                      <Clock size={12} color={colors.accent} />
                      <Text style={[styles.audioTimeText, typography.tabularNums]}>
                        {audioTimeStr}
                      </Text>
                    </View>
                  ) : null}
                  {dateStr ? <Text style={styles.dateText}>{dateStr}</Text> : null}
                </View>
              </Pressable>
            )
          })
        )}
      </ScrollView>

      {/* Reading Progress Footer */}
      <View style={styles.footer}>
        <View style={styles.footerTopRow}>
          <Text style={styles.footerLabel}>Sua leitura</Text>
          <Text style={[styles.footerPercent, typography.tabularNums]}>
            {progressPercent}%
          </Text>
        </View>
        <ProgressBar
          progress={progressPercent}
          height={5}
          accessibilityLabel={`Progresso de leitura ${progressPercent}%`}
        />
        <Text style={[styles.footerPages, typography.tabularNums]}>
          Página {Math.max(1, currentPage)} de {Math.max(1, totalPages)}
        </Text>
      </View>
    </BottomSheetModal>
  )
}

const styles = StyleSheet.create({
  sheetBody: {
    paddingHorizontal: 0,
    paddingTop: 0,
    flexShrink: 1,
  },
  tabRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabButton: {
    flex: 1,
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + 2,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.transparent,
  },
  tabButtonActive: {
    backgroundColor: colors.accentMuted,
    borderColor: 'rgba(224, 159, 76, 0.35)',
  },
  tabText: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.muted,
  },
  tabTextActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  listScroll: {
    maxHeight: 420,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: colors.accent,
    marginBottom: spacing.xs,
  },
  chapterGroup: {
    gap: spacing.xs,
  },
  chapterRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  chapterRowActive: {
    backgroundColor: colors.accentMuted,
  },
  activeIndicatorBar: {
    position: 'absolute',
    left: 0,
    top: 8,
    bottom: 8,
    width: 3,
    borderTopRightRadius: radii.xs,
    borderBottomRightRadius: radii.xs,
    backgroundColor: colors.accent,
  },
  chevronButton: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronSpacer: {
    width: spacing.md,
  },
  chapterPressArea: {
    flex: 1,
    minHeight: touchTargets.minIOS,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  rowPressed: {
    opacity: 0.78,
  },
  chapterTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  chapterTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: '500',
    color: colors.ink,
  },
  chapterTitleActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  readingNowLabel: {
    fontSize: 11,
    color: colors.accent,
    marginTop: 2,
  },
  pageBadge: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  subList: {
    marginLeft: spacing.lg,
    paddingLeft: spacing.sm,
    borderLeftWidth: 1,
    borderLeftColor: colors.borderStrong,
    gap: spacing.xs,
  },
  subRow: {
    position: 'relative',
    minHeight: touchTargets.minIOS,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    overflow: 'hidden',
  },
  subTitle: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: radii.full,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    color: colors.ink,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 18,
  },
  bookmarkCard: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    padding: spacing.md,
    gap: spacing.sm,
  },
  bookmarkCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  bookmarkTitleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  categoryDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
  },
  categoryLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  bookmarkTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.ink,
  },
  deleteButton: {
    width: touchTargets.minIOS,
    height: touchTargets.minIOS,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -spacing.xs,
    marginRight: -spacing.xs,
  },
  deleteButtonPressed: {
    backgroundColor: colors.dangerMuted,
  },
  quoteBox: {
    borderLeftWidth: 2.5,
    paddingLeft: spacing.sm + 2,
    paddingVertical: 2,
  },
  quoteText: {
    fontFamily: typography.fontSerif,
    fontSize: typography.sizes.sm,
    fontStyle: 'italic',
    color: colors.ink,
    lineHeight: 19,
  },
  bookmarkMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
    paddingTop: spacing.xs + 2,
    borderTopWidth: 1,
    borderTopColor: 'rgba(245, 242, 235, 0.06)',
  },
  metaText: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  audioTimeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  audioTimeText: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.accent,
  },
  dateText: {
    marginLeft: 'auto',
    fontSize: 11,
    color: colors.subtle,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.xs + 2,
    backgroundColor: colors.surface,
  },
  footerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.muted,
  },
  footerPercent: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: colors.accent,
  },
  footerPages: {
    fontSize: 11,
    color: colors.subtle,
    textAlign: 'right',
    marginTop: 2,
  },
})
