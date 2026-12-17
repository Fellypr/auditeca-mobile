import React, { useCallback, useMemo, useState } from 'react'
import {
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ListRenderItem as RNListRenderItem,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { FlashList, type ListRenderItem as FlashListRenderItem } from '@shopify/flash-list'
import * as Haptics from 'expo-haptics'
import {
  AlertCircle,
  Bell,
  Clock,
  Headphones,
  Plus,
  RefreshCw,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react-native'
import { BookIcon, Skeleton } from '@/shared/components'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatBookCount, formatDuration, getBookReadingState } from '@/shared/utils/format'
import { useAuthStore } from '@/features/auth/store'
import {
  BookListItem,
  BookShelfCarousel,
  HeroBookCard,
  LibraryEmptyState,
  LibraryToolbar,
  useDeleteBook,
  useLibraryData,
  type LibraryFilter,
  type LibraryView,
} from '@/features/library'
import type { DashboardBook } from '@/types'

function LibrarySkeleton() {
  return (
    <ScrollView
      contentContainerStyle={styles.skeletonContent}
      showsVerticalScrollIndicator={false}
    >
      {/* Hero Skeleton */}
      <View style={styles.skeletonHero}>
        <View style={styles.skeletonHeroTop}>
          <View style={styles.skeletonHeroInfo}>
            <Skeleton width="55%" height={14} borderRadius={radii.full} />
            <Skeleton width="90%" height={26} />
            <Skeleton width="72%" height={22} />
            <Skeleton width="45%" height={14} />
          </View>
          <Skeleton width={108} height={160} borderRadius={radii.xs} />
        </View>
        <Skeleton width="100%" height={6} borderRadius={radii.full} />
        <Skeleton width="100%" height={48} borderRadius={radii.md} />
      </View>

      {/* Shelf Skeleton */}
      <View style={styles.skeletonSection}>
        <Skeleton width={170} height={22} />
        <View style={styles.skeletonShelfRow}>
          <Skeleton width={172} height={232} borderRadius={radii.lg} />
          <Skeleton width={172} height={232} borderRadius={radii.lg} />
        </View>
      </View>

      {/* List Skeleton */}
      <View style={styles.skeletonSection}>
        <Skeleton width={140} height={22} />
        <Skeleton width="100%" height={48} borderRadius={radii.md} />
        <Skeleton width="100%" height={138} borderRadius={radii.lg} />
        <Skeleton width="100%" height={138} borderRadius={radii.lg} />
      </View>
    </ScrollView>
  )
}

export default function LibraryScreen() {
  const router = useRouter()
  const user = useAuthStore((state) => state.user)

  const {
    books,
    progress,
    dashboardBooks,
    isDemoFallback,
    isOfflineFallback,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useLibraryData()

  const deleteMutation = useDeleteBook()

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<LibraryFilter>('all')
  const [view, setView] = useState<LibraryView>('list')
  const [selectedHeroBookId, setSelectedHeroBookId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const firstName = useMemo(() => {
    const raw = user?.name?.trim()
    if (!raw) return null
    return raw.split(/\s+/)[0] ?? null
  }, [user?.name])

  const processingCount = useMemo(
    () => books.filter((b) => b.status === 'processando').length,
    [books]
  )

  const inProgressCount = useMemo(
    () => dashboardBooks.filter((item) => getBookReadingState(item) === 'in-progress').length,
    [dashboardBooks]
  )

  const measuredListeningSeconds = useMemo(
    () => progress.reduce((sum, item) => sum + (item.listenedSeconds ?? 0), 0),
    [progress]
  )

  const visibleBooks = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('pt-BR')
    return dashboardBooks.filter((item) => {
      const state = getBookReadingState(item)
      const matchesFilter =
        filter === 'all' ||
        (filter === 'in-progress' && state === 'in-progress') ||
        (filter === 'completed' && state === 'completed')
      const matchesQuery =
        !normalizedQuery || item.name.toLocaleLowerCase('pt-BR').includes(normalizedQuery)
      return matchesFilter && matchesQuery
    })
  }, [dashboardBooks, filter, query])

  const lastReadBook = useMemo(
    () => dashboardBooks.find((item) => item.lastReadAt) ?? null,
    [dashboardBooks]
  )

  const heroBook = useMemo(() => {
    if (selectedHeroBookId) {
      const selected = dashboardBooks.find((b) => b.id === selectedHeroBookId)
      if (selected) return selected
    }
    return lastReadBook ?? dashboardBooks[0] ?? null
  }, [dashboardBooks, lastReadBook, selectedHeroBookId])

  const activeShelfId = heroBook?.id ?? lastReadBook?.id ?? null
  const hasBooks = books.length > 0
  const hasSearch = query.trim().length > 0
  const emptyStateKind: 'library' | 'search' | 'filter' = !hasBooks
    ? 'library'
    : hasSearch
      ? 'search'
      : 'filter'

  const handleOpenReader = useCallback(
    (bookId: string) => {
      router.push(`/reader/${bookId}`)
    },
    [router]
  )

  const handleOpenAdd = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    router.push('/(tabs)/add')
  }, [router])

  const handleOpenTasks = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    router.push('/(tabs)/tasks')
  }, [router])

  const handleShelfSelect = useCallback(
    (bookId: string) => {
      if (activeShelfId === bookId) {
        handleOpenReader(bookId)
      } else {
        setSelectedHeroBookId(bookId)
      }
    },
    [activeShelfId, handleOpenReader]
  )

  const handleDeleteBook = useCallback(
    (book: DashboardBook) => {
      setDeleteError(null)
      setDeletingId(book.id)
      deleteMutation.mutate(book.id, {
        onError: (err) => {
          const message =
            err instanceof Error ? err.message : 'Não foi possível excluir o livro.'
          setDeleteError(message)
        },
        onSettled: () => {
          setDeletingId((current) => (current === book.id ? null : current))
        },
      })
    },
    [deleteMutation]
  )

  const handleRefresh = useCallback(() => {
    setDeleteError(null)
    void refetch()
  }, [refetch])

  const renderBookCard = useCallback(
    (item: DashboardBook, index: number) => {
      const isGrid = view === 'grid'
      return (
        <View
          style={[
            styles.itemWrapper,
            isGrid && (index % 2 === 0 ? styles.gridItemLeft : styles.gridItemRight),
          ]}
        >
          <BookListItem
            book={item}
            isLastRead={item.id === lastReadBook?.id}
            view={view}
            isDeleting={deletingId === item.id}
            onOpen={handleOpenReader}
            onDelete={handleDeleteBook}
          />
        </View>
      )
    },
    [deletingId, handleDeleteBook, handleOpenReader, lastReadBook?.id, view]
  )

  const renderFlashItem: FlashListRenderItem<DashboardBook> = useCallback(
    ({ item, index }) => renderBookCard(item, index),
    [renderBookCard]
  )

  const renderWebItem: RNListRenderItem<DashboardBook> = useCallback(
    ({ item, index }) => renderBookCard(item, index),
    [renderBookCard]
  )

  const listHeader = useMemo(
    () => (
      <View style={styles.headerSections}>
        {isDemoFallback ? (
          <View style={styles.demoBanner}>
            <Sparkles size={14} color={colors.accent} />
            <Text style={styles.demoBannerText}>
              Modo demonstração offline • Conecte sua conta em Perfil para sincronizar seus livros.
            </Text>
          </View>
        ) : null}

        {isOfflineFallback ? (
          <View style={styles.demoBanner}>
            <WifiOff size={14} color={colors.accent} />
            <Text style={styles.demoBannerText}>
              Sem conexão • Exibindo livros salvos offline neste dispositivo.
            </Text>
          </View>
        ) : null}

        {isError ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <AlertCircle size={16} color={colors.danger} />
            <Text style={styles.errorBannerText}>
              {error instanceof Error
                ? error.message
                : 'Não foi possível carregar sua biblioteca.'}
            </Text>
            <Pressable
              onPress={handleRefresh}
              accessibilityRole="button"
              accessibilityLabel="Tentar carregar novamente"
              style={({ pressed }) => [styles.retryButton, pressed && styles.buttonPressed]}
            >
              <RefreshCw size={14} color={colors.ink} />
              <Text style={styles.retryButtonText}>Tentar</Text>
            </Pressable>
          </View>
        ) : null}

        {deleteError ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <AlertCircle size={16} color={colors.danger} />
            <Text style={styles.errorBannerText}>{deleteError}</Text>
            <Pressable
              onPress={() => setDeleteError(null)}
              accessibilityRole="button"
              accessibilityLabel="Fechar aviso de erro"
              style={styles.dismissButton}
            >
              <X size={16} color={colors.muted} />
            </Pressable>
          </View>
        ) : null}

        {/* Featured / Last-Read Hero Card */}
        {heroBook ? (
          <HeroBookCard book={heroBook} onOpen={handleOpenReader} />
        ) : null}

        {/* Horizontal Snapping Shelf Carousel */}
        {hasBooks ? (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeadingRow}>
              <View style={styles.sectionHeadingText}>
                <Text style={styles.sectionTitle}>Estante de Leituras</Text>
                <Text style={styles.sectionSubtitle}>
                  Toque para destacar ou abrir rapidamente
                </Text>
              </View>
            </View>

            <BookShelfCarousel
              books={dashboardBooks}
              selectedBookId={activeShelfId}
              onSelectBook={handleShelfSelect}
              onAddBook={handleOpenAdd}
            />
          </View>
        ) : null}

        {/* Library Metrics */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Sua Biblioteca</Text>

          <View style={styles.metricsRow}>
            <View style={styles.metricCard}>
              <BookIcon size={18} />
              <Text style={[styles.metricValue, typography.tabularNums]}>
                {books.length}
              </Text>
              <Text style={styles.metricLabel} numberOfLines={1}>
                {formatBookCount(books.length).replace(/^\d+\s*/, '')}
              </Text>
            </View>

            <View style={styles.metricCard}>
              <Headphones size={16} color={colors.info} />
              <Text style={[styles.metricValue, typography.tabularNums]}>
                {inProgressCount}
              </Text>
              <Text style={styles.metricLabel} numberOfLines={1}>
                Em andamento
              </Text>
            </View>

            <View style={styles.metricCard}>
              <Clock size={16} color={colors.success} />
              <Text style={[styles.metricValue, typography.tabularNums]} numberOfLines={1}>
                {formatDuration(measuredListeningSeconds)}
              </Text>
              <Text style={styles.metricLabel} numberOfLines={1}>
                Tempo ouvido
              </Text>
            </View>
          </View>

          <LibraryToolbar
            query={query}
            onQueryChange={setQuery}
            filter={filter}
            onFilterChange={setFilter}
            view={view}
            onViewChange={setView}
            count={visibleBooks.length}
          />
        </View>
      </View>
    ),
    [
      activeShelfId,
      books.length,
      dashboardBooks,
      deleteError,
      error,
      filter,
      handleOpenAdd,
      handleOpenReader,
      handleRefresh,
      handleShelfSelect,
      hasBooks,
      heroBook,
      inProgressCount,
      isDemoFallback,
      isOfflineFallback,
      isError,
      measuredListeningSeconds,
      query,
      view,
      visibleBooks.length,
    ]
  )

  const listEmpty = useMemo(
    () => (
      <LibraryEmptyState
        kind={emptyStateKind}
        query={query.trim()}
        activeFilter={filter === 'completed' ? 'concluídos' : 'em andamento'}
        onAddBook={handleOpenAdd}
        onClearSearch={() => setQuery('')}
        onShowAll={() => {
          setFilter('all')
          setQuery('')
        }}
      />
    ),
    [emptyStateKind, filter, handleOpenAdd, query]
  )

  const refreshControl = (
    <RefreshControl
      refreshing={isRefetching}
      onRefresh={handleRefresh}
      tintColor={colors.accent}
      colors={[colors.accent]}
      progressBackgroundColor={colors.surface}
    />
  )

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Sticky Top Brand Header */}
      <View style={styles.topBar}>
        <View style={styles.brandRow}>
          <View style={styles.brandLogo}>
            <BookIcon size={24} />
          </View>
          <View style={styles.brandTextWrap}>
            <Text style={styles.brandName}>Auditeca</Text>
            <Text style={styles.brandSub} numberOfLines={1}>
              {firstName ? `Olá, ${firstName}` : 'Audiolivros Sincronizados'}
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={handleOpenTasks}
            accessibilityRole="button"
            accessibilityLabel={
              processingCount > 0
                ? `Atividades: ${processingCount} em processamento`
                : 'Abrir central de atividades'
            }
            style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}
          >
            <Bell size={20} color={processingCount > 0 ? colors.accent : colors.ink} />
            {processingCount > 0 ? (
              <View style={styles.tasksBadge}>
                <Text style={[styles.tasksBadgeText, typography.tabularNums]}>
                  {processingCount}
                </Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            onPress={handleOpenAdd}
            accessibilityRole="button"
            accessibilityLabel="Adicionar novo livro"
            style={({ pressed }) => [styles.addHeaderButton, pressed && styles.addHeaderButtonPressed]}
          >
            <Plus size={20} color={colors.accentForeground} />
          </Pressable>
        </View>
      </View>

      {isLoading ? (
        <LibrarySkeleton />
      ) : (
        <View style={styles.listContainer}>
          {Platform.OS === 'web' ? (
            <FlatList
              key={view}
              data={visibleBooks}
              renderItem={renderWebItem}
              keyExtractor={(item) => item.id}
              numColumns={view === 'grid' ? 2 : 1}
              ListHeaderComponent={listHeader}
              ListEmptyComponent={listEmpty}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              extraData={{ deletingId, view, lastReadId: lastReadBook?.id }}
              refreshControl={refreshControl}
            />
          ) : (
            <FlashList
              key={view}
              data={visibleBooks}
              renderItem={renderFlashItem}
              keyExtractor={(item) => item.id}
              numColumns={view === 'grid' ? 2 : 1}
              ListHeaderComponent={listHeader}
              ListEmptyComponent={listEmpty}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              extraData={{ deletingId, view, lastReadId: lastReadBook?.id }}
              refreshControl={refreshControl}
            />
          )}
        </View>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContainer: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
    gap: spacing.md,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  brandLogo: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTextWrap: {
    flex: 1,
  },
  brandName: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.lg + 2,
    color: colors.ink,
    lineHeight: 24,
  },
  brandSub: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconButtonPressed: {
    backgroundColor: colors.elevated,
  },
  addHeaderButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addHeaderButtonPressed: {
    backgroundColor: colors.accentPressed,
  },
  tasksBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tasksBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.accentForeground,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.base,
    paddingBottom: 120,
  },
  headerSections: {
    gap: spacing.xl,
    marginBottom: spacing.base,
  },
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  demoBannerText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    lineHeight: 17,
    color: colors.ink,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerMuted,
    borderWidth: 1,
    borderColor: 'rgba(248, 81, 73, 0.35)',
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  errorBannerText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    lineHeight: 17,
    color: colors.ink,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  retryButtonText: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.ink,
  },
  dismissButton: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    opacity: 0.8,
  },
  sectionBlock: {
    gap: spacing.md,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  sectionHeadingText: {
    flex: 1,
    gap: 2,
  },
  sectionTitle: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.xl,
    color: colors.ink,
  },
  sectionSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    gap: 4,
  },
  metricValue: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.base,
    color: colors.ink,
    marginTop: 2,
  },
  metricLabel: {
    fontSize: 11,
    color: colors.muted,
    textAlign: 'center',
  },
  itemWrapper: {
    marginBottom: spacing.md,
    flex: 1,
  },
  gridItemLeft: {
    paddingRight: spacing.xs + 2,
  },
  gridItemRight: {
    paddingLeft: spacing.xs + 2,
  },
  skeletonContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.base,
    paddingBottom: 120,
    gap: spacing.xl,
  },
  skeletonHero: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    gap: spacing.base,
  },
  skeletonHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.base,
  },
  skeletonHeroInfo: {
    flex: 1,
    gap: spacing.sm,
  },
  skeletonSection: {
    gap: spacing.md,
  },
  skeletonShelfRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
})
