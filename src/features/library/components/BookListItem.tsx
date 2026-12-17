import React, { useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import { CheckCircle2, Clock, Download, HardDrive, Play, Trash2, X } from 'lucide-react-native'
import { ProgressBar } from '@/shared/components'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatDuration, formatPosition, getBookReadingState } from '@/shared/utils/format'
import {
  formatBytes,
  isNativeStorageSupported,
  useOfflineStore,
} from '@/features/offline'
import type { DashboardBook } from '@/types'
import { BookCover } from './BookCover'

export interface BookListItemProps {
  book: DashboardBook
  isLastRead: boolean
  view: 'list' | 'grid'
  isDeleting?: boolean
  onOpen: (bookId: string) => void
  onDelete: (book: DashboardBook) => void
}

function StatusBadge({ book }: { book: DashboardBook }) {
  const state = getBookReadingState(book)
  const hasParts =
    typeof book.completedParts === 'number' &&
    typeof book.totalParts === 'number' &&
    book.totalParts > 0

  if (book.status === 'processando') {
    return (
      <View style={[styles.badge, styles.badgeProcessing]}>
        <View style={styles.dotWarning} />
        <Text style={[styles.badgeText, styles.badgeTextWarning]} numberOfLines={1}>
          {hasParts
            ? `Gerando (${book.completedParts}/${book.totalParts})`
            : 'Gerando áudio...'}
        </Text>
      </View>
    )
  }

  if (state === 'completed') {
    return (
      <View style={[styles.badge, styles.badgeCompleted]}>
        <CheckCircle2 size={12} color={colors.success} />
        <Text style={[styles.badgeText, styles.badgeTextSuccess]} numberOfLines={1}>
          Concluído
        </Text>
      </View>
    )
  }

  if (state === 'in-progress') {
    return (
      <View style={[styles.badge, styles.badgeInProgress]}>
        <View style={styles.dotAccent} />
        <Text style={[styles.badgeText, styles.badgeTextAccent]} numberOfLines={1}>
          Em andamento
        </Text>
      </View>
    )
  }

  return (
    <View style={[styles.badge, styles.badgeNew]}>
      <Text style={[styles.badgeText, styles.badgeTextMuted]} numberOfLines={1}>
        Novo
      </Text>
    </View>
  )
}

export function BookListItem({
  book,
  isLastRead,
  view,
  isDeleting = false,
  onOpen,
  onDelete,
}: BookListItemProps) {
  const [confirmingBookId, setConfirmingBookId] = useState<string | null>(null)
  const isConfirming = confirmingBookId === book.id
  const state = getBookReadingState(book)
  const actionLabel = state === 'not-started' ? 'Iniciar' : 'Continuar'

  const storedEntry = useOfflineStore((s) => s.entries[book.id] ?? null)
  const activeDownload = useOfflineStore((s) => s.activeDownloads[book.id] ?? null)
  const downloadOffline = useOfflineStore((s) => s.downloadOffline)
  const cancelDownload = useOfflineStore((s) => s.cancelDownload)
  const removeOfflineBook = useOfflineStore((s) => s.removeOfflineBook)

  const canOfflineDownload =
    isNativeStorageSupported() &&
    book.status !== 'processando' &&
    Boolean(book.audioUrl) &&
    !book.id.startsWith('demo-')
  const isOfflineSaved = storedEntry?.tier === 'offline'
  const isDownloadingOffline =
    Boolean(activeDownload) &&
    activeDownload?.status !== 'error' &&
    activeDownload?.tier === 'offline'
  const downloadPercent = isDownloadingOffline
    ? Math.round((activeDownload?.progress ?? 0) * 100)
    : 0

  const handleOfflinePress = () => {
    void Haptics.selectionAsync().catch(() => {})
    if (isDownloadingOffline) {
      cancelDownload(book.id)
      return
    }
    if (isOfflineSaved) {
      Alert.alert(
        'Remover download offline',
        `Deseja remover "${book.name}" do armazenamento local? O livro continuará disponível na sua conta.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Remover',
            style: 'destructive',
            onPress: () => {
              void removeOfflineBook(book.id)
            },
          },
        ]
      )
      return
    }
    void downloadOffline(book)
  }

  const offlineActionButton = canOfflineDownload ? (
    <Pressable
      onPress={handleOfflinePress}
      accessibilityRole="button"
      accessibilityLabel={
        isDownloadingOffline
          ? `Cancelar download offline de ${book.name}`
          : isOfflineSaved
            ? `Remover download offline de ${book.name}`
            : `Baixar ${book.name} para ouvir offline`
      }
      style={({ pressed }) => [
        styles.offlineButton,
        isOfflineSaved && styles.offlineButtonSaved,
        isDownloadingOffline && styles.offlineButtonDownloading,
        pressed && styles.pressed,
      ]}
    >
      {isDownloadingOffline ? (
        <View style={styles.offlineProgressInline}>
          <Text style={[styles.offlineProgressText, typography.tabularNums]}>
            {downloadPercent}%
          </Text>
          <X size={12} color={colors.accent} />
        </View>
      ) : isOfflineSaved ? (
        <HardDrive size={17} color={colors.success} />
      ) : (
        <Download size={17} color={colors.muted} />
      )}
    </Pressable>
  ) : null

  const handleOpen = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    onOpen(book.id)
  }

  const handleStartDelete = () => {
    if (isDeleting) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
    setConfirmingBookId(book.id)
  }

  const handleCancelDelete = () => {
    setConfirmingBookId(null)
  }

  const handleConfirmDelete = () => {
    if (isDeleting) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {})
    setConfirmingBookId(null)
    onDelete(book)
  }

  const confirmPill = (
    <View style={styles.confirmPill}>
      <Text style={styles.confirmLabel} numberOfLines={1}>
        Excluir?
      </Text>
      <View style={styles.confirmButtons}>
        <Pressable
          onPress={handleConfirmDelete}
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityLabel={`Confirmar exclusão de ${book.name}`}
          style={({ pressed }) => [
            styles.confirmYesButton,
            pressed && styles.pressed,
          ]}
        >
          {isDeleting ? (
            <ActivityIndicator size="small" color={colors.ink} />
          ) : (
            <Text style={styles.confirmYesText}>Sim</Text>
          )}
        </Pressable>
        <Pressable
          onPress={handleCancelDelete}
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityLabel="Cancelar exclusão"
          style={({ pressed }) => [
            styles.confirmNoButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.confirmNoText}>Não</Text>
        </Pressable>
      </View>
    </View>
  )

  if (view === 'grid') {
    return (
      <View style={styles.gridCard}>
        <View style={styles.gridTop}>
          <View style={styles.badgeRow}>
            <StatusBadge book={book} />
            {isOfflineSaved ? (
              <View style={[styles.badge, styles.badgeOffline]}>
                <HardDrive size={11} color={colors.success} />
                <Text style={[styles.badgeText, styles.badgeTextSuccess]}>Offline</Text>
              </View>
            ) : null}
          </View>

          <Pressable
            onPress={handleOpen}
            accessibilityRole="button"
            accessibilityLabel={`Abrir livro: ${book.name}`}
            style={({ pressed }) => [styles.gridCoverWrap, pressed && styles.pressed]}
          >
            <BookCover name={book.name} coverUrl={book.coverUrl} size="lg" width={92} height={136} />
          </Pressable>

          <Pressable onPress={handleOpen} accessibilityRole="button">
            <Text style={styles.gridTitle} numberOfLines={2}>
              {book.name}
            </Text>
          </Pressable>

          <View style={styles.gridMeta}>
            {book.durationSeconds ? (
              <View style={styles.metaInline}>
                <Clock size={12} color={colors.muted} />
                <Text style={[styles.metaText, typography.tabularNums]}>
                  {formatDuration(book.durationSeconds)}
                </Text>
              </View>
            ) : null}
            {isLastRead ? (
              <Text style={styles.lastReadLabel}>Última leitura</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.gridFooter}>
          {isDownloadingOffline ? (
            <View style={styles.downloadBanner}>
              <Text style={[styles.downloadBannerText, typography.tabularNums]}>
                Baixando para ouvir offline · {downloadPercent}%
              </Text>
              <ProgressBar
                progress={Math.max(2, downloadPercent)}
                height={4}
                color={colors.info}
                trackColor={colors.elevated}
              />
            </View>
          ) : null}

          {book.progressPercent !== null ? (
            <View style={styles.gridProgressWrap}>
              <View style={styles.gridProgressHeader}>
                <Text style={styles.progressLabel}>Progresso</Text>
                <Text style={[styles.progressValue, typography.tabularNums]}>
                  {book.progressPercent}%
                </Text>
              </View>
              <ProgressBar
                progress={Math.max(book.progressPercent > 0 ? 2 : 0, book.progressPercent)}
                height={5}
                color={colors.accent}
                trackColor={colors.elevated}
              />
            </View>
          ) : null}

          {isConfirming ? (
            confirmPill
          ) : (
            <View style={styles.actionsRow}>
              <Pressable
                onPress={handleStartDelete}
                disabled={isDeleting}
                accessibilityRole="button"
                accessibilityLabel={`Excluir livro: ${book.name}`}
                style={({ pressed }) => [
                  styles.deleteButton,
                  pressed && styles.deleteButtonPressed,
                ]}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color={colors.danger} />
                ) : (
                  <Trash2 size={17} color={colors.muted} />
                )}
              </Pressable>

              {offlineActionButton}

              <Pressable
                onPress={handleOpen}
                accessibilityRole="button"
                accessibilityLabel={`${actionLabel}: ${book.name}`}
                style={({ pressed }) => [
                  styles.playButton,
                  styles.playButtonFlex,
                  pressed && styles.playButtonPressed,
                ]}
              >
                <Play
                  size={14}
                  color={colors.accentForeground}
                  fill={colors.accentForeground}
                />
                <Text style={styles.playButtonText} numberOfLines={1}>
                  {actionLabel}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    )
  }

  return (
    <View style={styles.listCard}>
      <Pressable
        onPress={handleOpen}
        accessibilityRole="button"
        accessibilityLabel={`Abrir livro: ${book.name}`}
        style={({ pressed }) => [styles.listMain, pressed && styles.pressed]}
      >
        <BookCover name={book.name} coverUrl={book.coverUrl} size="md" />

        <View style={styles.listInfo}>
          <View style={styles.badgeRow}>
            <StatusBadge book={book} />
            {isOfflineSaved ? (
              <View style={[styles.badge, styles.badgeOffline]}>
                <HardDrive size={11} color={colors.success} />
                <Text style={[styles.badgeText, styles.badgeTextSuccess]}>
                  Offline{storedEntry ? ` · ${formatBytes(storedEntry.sizeBytes)}` : ''}
                </Text>
              </View>
            ) : null}
            {isLastRead ? (
              <Text style={styles.lastReadLabel}>Última leitura</Text>
            ) : null}
          </View>

          <Text style={styles.listTitle} numberOfLines={2}>
            {book.name}
          </Text>

          <View style={styles.metaRow}>
            {book.currentTime > 0 ? (
              <Text style={[styles.metaText, typography.tabularNums]}>
                Posição:{' '}
                <Text style={styles.metaStrong}>
                  {formatPosition(book.currentTime)}
                </Text>
              </Text>
            ) : null}
            {book.durationSeconds ? (
              <Text style={[styles.metaText, typography.tabularNums]}>
                Duração:{' '}
                <Text style={styles.metaStrong}>
                  {formatDuration(book.durationSeconds)}
                </Text>
              </Text>
            ) : null}
            {isDownloadingOffline ? (
            <View style={styles.downloadBanner}>
              <Text style={[styles.downloadBannerText, typography.tabularNums]}>
                Baixando para ouvir offline · {downloadPercent}%
              </Text>
              <ProgressBar
                progress={Math.max(2, downloadPercent)}
                height={4}
                color={colors.info}
                trackColor={colors.elevated}
              />
            </View>
          ) : null}

          {book.progressPercent !== null ? (
              <Text style={[styles.percentInline, typography.tabularNums]}>
                {book.progressPercent}%
              </Text>
            ) : null}
          </View>

          {isDownloadingOffline ? (
            <View style={styles.downloadBanner}>
              <Text style={[styles.downloadBannerText, typography.tabularNums]}>
                Baixando para ouvir offline · {downloadPercent}%
              </Text>
              <ProgressBar
                progress={Math.max(2, downloadPercent)}
                height={4}
                color={colors.info}
                trackColor={colors.elevated}
              />
            </View>
          ) : null}

          {book.progressPercent !== null ? (
            <ProgressBar
              progress={Math.max(book.progressPercent > 0 ? 2 : 0, book.progressPercent)}
              height={5}
              color={colors.accent}
              trackColor={colors.elevated}
            />
          ) : null}
        </View>
      </Pressable>

      <View style={styles.listActions}>
        {isConfirming ? (
          confirmPill
        ) : (
          <>
            <Pressable
              onPress={handleStartDelete}
              disabled={isDeleting}
              accessibilityRole="button"
              accessibilityLabel={`Excluir livro: ${book.name}`}
              style={({ pressed }) => [
                styles.deleteButton,
                pressed && styles.deleteButtonPressed,
              ]}
            >
              {isDeleting ? (
                <ActivityIndicator size="small" color={colors.danger} />
              ) : (
                <Trash2 size={18} color={colors.muted} />
              )}
            </Pressable>

            {offlineActionButton}

            <Pressable
              onPress={handleOpen}
              accessibilityRole="button"
              accessibilityLabel={`${actionLabel}: ${book.name}`}
              style={({ pressed }) => [
                styles.playButton,
                styles.playButtonFlex,
                pressed && styles.playButtonPressed,
              ]}
            >
              <Play
                size={15}
                color={colors.accentForeground}
                fill={colors.accentForeground}
              />
              <Text style={styles.playButtonText}>{actionLabel}</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  listCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: spacing.base,
    gap: spacing.md,
  },
  listMain: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  listInfo: {
    flex: 1,
    gap: spacing.sm,
  },
  listTitle: {
    fontFamily: typography.fontBrandMedium,
    fontSize: typography.sizes.base,
    lineHeight: 22,
    color: colors.ink,
  },
  listActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  gridCard: {
    flex: 1,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: spacing.md,
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  gridTop: {
    gap: spacing.sm,
  },
  gridCoverWrap: {
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  gridTitle: {
    fontFamily: typography.fontBrandMedium,
    fontSize: typography.sizes.md,
    lineHeight: 20,
    minHeight: 40,
    color: colors.ink,
  },
  gridMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  gridFooter: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  gridProgressWrap: {
    gap: spacing.xs,
  },
  gridProgressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontSize: 11,
    color: colors.muted,
  },
  progressValue: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.ink,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radii.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderWidth: 1,
  },
  badgeProcessing: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  badgeCompleted: {
    backgroundColor: 'rgba(63, 185, 80, 0.14)',
    borderColor: 'rgba(63, 185, 80, 0.3)',
  },
  badgeInProgress: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.border,
  },
  badgeNew: {
    backgroundColor: colors.elevated,
    borderColor: colors.borderStrong,
  },
  badgeOffline: {
    backgroundColor: 'rgba(63, 185, 80, 0.14)',
    borderColor: 'rgba(63, 185, 80, 0.34)',
  },
  downloadBanner: {
    gap: 4,
  },
  downloadBannerText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.info,
  },
  offlineButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  offlineButtonSaved: {
    backgroundColor: 'rgba(63, 185, 80, 0.14)',
    borderColor: 'rgba(63, 185, 80, 0.36)',
  },
  offlineButtonDownloading: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  offlineProgressInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  offlineProgressText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accent,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  badgeTextWarning: {
    color: colors.warning,
  },
  badgeTextSuccess: {
    color: colors.success,
  },
  badgeTextAccent: {
    color: colors.accent,
  },
  badgeTextMuted: {
    color: colors.muted,
  },
  dotWarning: {
    width: 6,
    height: 6,
    borderRadius: radii.full,
    backgroundColor: colors.warning,
  },
  dotAccent: {
    width: 6,
    height: 6,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  lastReadLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.accent,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
  },
  metaInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  metaStrong: {
    color: colors.ink,
    fontWeight: '600',
  },
  percentInline: {
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    color: colors.accent,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  confirmPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(248, 81, 73, 0.38)',
    backgroundColor: colors.dangerMuted,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: 2,
    minHeight: touchTargets.compactHeight,
  },
  confirmLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
  },
  confirmButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  confirmYesButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight - 4,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmYesText: {
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    color: colors.ink,
  },
  confirmNoButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight - 4,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmNoText: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.muted,
  },
  deleteButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButtonPressed: {
    backgroundColor: colors.dangerMuted,
    borderColor: 'rgba(248, 81, 73, 0.4)',
  },
  playButton: {
    minHeight: touchTargets.compactHeight,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  playButtonFlex: {
    flex: 1,
  },
  playButtonPressed: {
    backgroundColor: colors.accentPressed,
    transform: [{ scale: 0.985 }],
  },
  playButtonText: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: colors.accentForeground,
  },
  pressed: {
    opacity: 0.84,
  },
})
