import React, { useEffect, useMemo } from 'react'
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  CheckCircle2,
  Play,
  Plus,
  Sparkles,
} from 'lucide-react-native'
import { AppButton, ProgressBar, Skeleton } from '@/shared/components'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { useAuthStore } from '@/features/auth/store'
import {
  DEFAULT_VPS_URL,
  fetchBooksForTasks,
  fetchVpsJobStatus,
  syncBookJob,
  updateTrackedTask,
} from '@/features/upload'
import type { BookRecord } from '@/types'

export default function TasksScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id ?? 'anon')
  const isDemoMode = useAuthStore((s) => s.isDemoMode)

  const {
    data: books = [],
    isLoading,
    isRefetching,
    refetch,
  } = useQuery<BookRecord[]>({
    queryKey: ['tasks-books', userId, isDemoMode],
    queryFn: fetchBooksForTasks,
    staleTime: 10_000,
  })

  const processingBooks = useMemo(
    () => books.filter((b) => b.status === 'processando'),
    [books]
  )

  const completedBooks = useMemo(
    () => books.filter((b) => b.status === 'concluido').slice(0, 10),
    [books]
  )

  const hasActive = processingBooks.length > 0

  // Poll active processing books every 5 seconds via /api/books/sync-job
  useEffect(() => {
    if (!hasActive) return

    let cancelled = false

    const syncAllActive = async () => {
      let anyUpdated = false

      await Promise.all(
        processingBooks.map(async (book) => {
          if (!book.jobId) return
          try {
            const result = await syncBookJob(book.id, book.jobId, DEFAULT_VPS_URL)
            if (result.updated) {
              anyUpdated = true
              await updateTrackedTask(book.id, {
                status: result.status || book.status,
                completedParts: result.completedParts ?? book.completedParts,
                totalParts: result.totalParts ?? book.totalParts,
                durationSeconds: result.durationSeconds ?? book.durationSeconds,
              })
            }
          } catch {
            // Fallback directly to VPS status if backend is unreachable
            try {
              const vpsStatus = await fetchVpsJobStatus(book.jobId, DEFAULT_VPS_URL)
              const nextStatus =
                vpsStatus.status === 'concluido' || vpsStatus.status === 'sucesso'
                  ? 'concluido'
                  : 'processando'
              const nextComp =
                nextStatus === 'concluido'
                  ? Number(vpsStatus.total_partes) || book.totalParts || 0
                  : Number(vpsStatus.partes_concluidas) || book.completedParts || 0
              const nextTotal = Number(vpsStatus.total_partes) || book.totalParts || 0

              if (
                nextComp !== (book.completedParts || 0) ||
                nextStatus !== book.status
              ) {
                anyUpdated = true
                await updateTrackedTask(book.id, {
                  status: nextStatus,
                  completedParts: nextComp,
                  totalParts: nextTotal,
                })
              }
            } catch {
              // ignore transient offline errors
            }
          }
        })
      )

      if (!cancelled && anyUpdated) {
        void queryClient.invalidateQueries({ queryKey: ['tasks-books'] })
        void queryClient.invalidateQueries({ queryKey: ['library'] })
      }
    }

    void syncAllActive()
    const intervalId = setInterval(() => {
      void syncAllActive()
    }, 5000)

    return () => {
      cancelled = true
      clearInterval(intervalId)
    }
  }, [hasActive, processingBooks, queryClient])

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerIconWrap}>
              <Bell size={20} color={colors.accent} />
            </View>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>Central de Tarefas</Text>
              <Text style={styles.subtitle}>Sincronização de audiolivros na nuvem</Text>
            </View>
            {hasActive ? (
              <View style={styles.activeBadge}>
                <Text style={[styles.activeBadgeText, typography.tabularNums]}>
                  {processingBooks.length} gerando
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {isLoading ? (
          <View style={styles.skeletonGroup}>
            <Skeleton height={112} borderRadius={radii.lg} />
            <Skeleton height={72} borderRadius={radii.lg} />
            <Skeleton height={72} borderRadius={radii.lg} />
          </View>
        ) : (
          <>
            {/* Section 1: Active Processing Books */}
            {hasActive ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.liveRow}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveLabel}>Em 2º plano na nuvem</Text>
                  </View>
                  <Text style={styles.sectionMeta}>Atualiza a cada 5s</Text>
                </View>

                {processingBooks.map((book) => {
                  const completed = Number(book.completedParts) || 0
                  const total = Number(book.totalParts) || 0
                  const remaining = Math.max(0, total - completed)
                  const percent =
                    total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0

                  return (
                    <View key={book.id} style={styles.processingCard}>
                      <View style={styles.processingTopRow}>
                        <Text style={styles.bookName} numberOfLines={1}>
                          {book.name}
                        </Text>
                        <Text style={[styles.percentText, typography.tabularNums]}>
                          {percent}%
                        </Text>
                      </View>

                      <ProgressBar
                        progress={Math.max(4, percent)}
                        height={6}
                        accessibilityLabel={`Progresso de ${book.name}: ${percent}%`}
                      />

                      <View style={styles.partsRow}>
                        <Text style={[styles.partsPrimary, typography.tabularNums]}>
                          {total > 0
                            ? `Parte ${completed} de ${total}`
                            : 'Iniciando sintetização...'}
                        </Text>
                        <Text style={styles.partsSecondary}>
                          {total > 0
                            ? remaining > 0
                              ? `Faltam ${remaining} partes`
                              : 'Quase pronto...'
                            : 'Preparando áudio'}
                        </Text>
                      </View>

                      <Text style={styles.tipText}>
                        Você pode navegar pelo app; a IA continua gerando o áudio na nuvem.
                      </Text>
                    </View>
                  )
                })}
              </View>
            ) : null}

            {/* Section 2: Ready to Listen */}
            {completedBooks.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Prontos para ouvir</Text>

                {completedBooks.map((book) => (
                  <View key={book.id} style={styles.completedCard}>
                    <View style={styles.completedLeft}>
                      <View style={styles.checkIconWrap}>
                        <CheckCircle2 size={20} color={colors.success} />
                      </View>
                      <View style={styles.completedTextWrap}>
                        <Text style={styles.completedName} numberOfLines={1}>
                          {book.name}
                        </Text>
                        <Text style={styles.completedMeta}>100% concluído</Text>
                      </View>
                    </View>

                    <Pressable
                      onPress={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
                        router.push(`/reader/${book.id}`)
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Ouvir ${book.name}`}
                      style={({ pressed }) => [
                        styles.listenButton,
                        pressed && styles.listenButtonPressed,
                      ]}
                    >
                      <Play size={14} color={colors.accent} fill={colors.accent} />
                      <Text style={styles.listenButtonText}>Ouvir</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Empty State */}
            {!hasActive && completedBooks.length === 0 ? (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconWrap}>
                  <Sparkles size={28} color={colors.accent} />
                </View>
                <Text style={styles.emptyTitle}>Tudo em dia!</Text>
                <Text style={styles.emptySubtitle}>
                  Nenhum livro sendo gerado no momento. Ao adicionar um novo audiolivro com IA, você acompanha o progresso aqui.
                </Text>
                <AppButton
                  title="Adicionar novo livro"
                  variant="primary"
                  leftIcon={<Plus size={18} color={colors.accentForeground} />}
                  onPress={() => router.push('/(tabs)/add')}
                  style={styles.emptyCta}
                />
              </View>
            ) : null}
          </>
        )}

        {/* Footer Status */}
        <View style={styles.footerBar}>
          <View style={styles.onlineRow}>
            <View style={styles.onlineDot} />
            <Text style={styles.footerText}>VPS Motor de IA Online</Text>
          </View>
          <Text style={styles.footerText}>Auditeca v2.0</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.base,
    paddingBottom: spacing.xxxl + spacing.xxl,
    gap: spacing.xl,
  },
  header: {
    gap: spacing.sm,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerIconWrap: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.xl,
    color: colors.ink,
  },
  subtitle: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
    marginTop: 2,
  },
  activeBadge: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 1,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: 'rgba(224, 159, 76, 0.35)',
  },
  activeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accent,
  },
  skeletonGroup: {
    gap: spacing.md,
  },
  section: {
    gap: spacing.md,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  liveLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    color: colors.accent,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  sectionMeta: {
    fontSize: 11,
    color: colors.subtle,
  },
  sectionTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  processingCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: 'rgba(224, 159, 76, 0.3)',
    backgroundColor: colors.surface,
    padding: spacing.base,
    gap: spacing.sm + 2,
  },
  processingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  bookName: {
    flex: 1,
    fontSize: typography.sizes.md,
    fontWeight: '700',
    color: colors.ink,
  },
  percentText: {
    fontSize: typography.sizes.md,
    fontWeight: '700',
    color: colors.accent,
  },
  partsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  partsPrimary: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.ink,
  },
  partsSecondary: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  tipText: {
    fontSize: 11,
    color: colors.subtle,
    lineHeight: 16,
  },
  completedCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  completedLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  checkIconWrap: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: 'rgba(63, 185, 80, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  completedName: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    color: colors.ink,
  },
  completedMeta: {
    fontSize: typography.sizes.xs,
    color: colors.success,
  },
  listenButton: {
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: 'rgba(224, 159, 76, 0.35)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + 2,
  },
  listenButtonPressed: {
    opacity: 0.78,
  },
  listenButtonText: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: colors.accent,
  },
  emptyCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.lg,
    color: colors.ink,
  },
  emptySubtitle: {
    fontSize: typography.sizes.sm,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 280,
  },
  emptyCta: {
    marginTop: spacing.md,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  onlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: radii.full,
    backgroundColor: colors.success,
  },
  footerText: {
    fontSize: 11,
    color: colors.subtle,
  },
})
