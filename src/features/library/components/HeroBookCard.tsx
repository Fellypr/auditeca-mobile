import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import * as Haptics from 'expo-haptics'
import { BookOpen, Headphones, Play } from 'lucide-react-native'
import { ProgressBar } from '@/shared/components'
import { colors, radii, shadows, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatDuration, formatPosition } from '@/shared/utils/format'
import type { DashboardBook } from '@/types'
import { BookCover } from './BookCover'

export interface HeroBookCardProps {
  book: DashboardBook
  onOpen: (bookId: string) => void
}

export function HeroBookCard({ book, onOpen }: HeroBookCardProps) {
  const rawAccent = typeof book.accentColor === 'string' ? book.accentColor.trim() : ''
  const backdropColor =
    rawAccent && (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(rawAccent) || /^(rgb|hsl)a?\(/i.test(rawAccent))
      ? rawAccent
      : colors.surface
  const hasProgress = book.currentTime > 0
  const eyebrowText = hasProgress ? 'Continuando de onde parou' : 'Destaque da sua estante'
  const ctaLabel = hasProgress ? 'Continuar a leitura' : 'Iniciar a leitura'

  const handleOpen = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
    onOpen(book.id)
  }

  return (
    <View
      style={[styles.card, { backgroundColor: backdropColor }, shadows.card]}
      accessibilityRole="summary"
      accessibilityLabel={`Livro em destaque: ${book.name}`}
    >
      {/* Dynamic accent dark gradient scrim for guaranteed text contrast */}
      <View pointerEvents="none" style={styles.scrimContainer}>
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="heroScrim" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#0B1117" stopOpacity="0.48" />
              <Stop offset="0.55" stopColor="#0B1117" stopOpacity="0.72" />
              <Stop offset="1" stopColor="#0B1117" stopOpacity="0.92" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroScrim)" />
        </Svg>
      </View>

      <View style={styles.content}>
        <View style={styles.topRow}>
          <View style={styles.infoColumn}>
            <View style={styles.eyebrowRow}>
              <View style={styles.eyebrowDot} />
              <Text style={styles.eyebrowText} numberOfLines={1}>
                {eyebrowText}
              </Text>
            </View>

            <Text style={styles.title} numberOfLines={3}>
              {book.name}
            </Text>

            <View style={styles.metaList}>
              {hasProgress ? (
                <View style={styles.metaItem}>
                  <BookOpen size={14} color={colors.accent} />
                  <Text style={[styles.metaText, typography.tabularNums]}>
                    {formatPosition(book.currentTime)}
                  </Text>
                </View>
              ) : null}

              {hasProgress && book.durationSeconds ? (
                <Text style={styles.metaDot}>·</Text>
              ) : null}

              {book.durationSeconds ? (
                <View style={styles.metaItem}>
                  <Headphones size={14} color={colors.accent} />
                  <Text style={[styles.metaText, typography.tabularNums]}>
                    {formatDuration(book.durationSeconds)}
                  </Text>
                </View>
              ) : null}
            </View>

            {book.progressPercent !== null ? (
              <Text style={[styles.percentText, typography.tabularNums]}>
                {book.progressPercent}% concluído
              </Text>
            ) : null}
          </View>

          <Pressable
            onPress={handleOpen}
            accessibilityRole="button"
            accessibilityLabel={`Abrir capa de ${book.name}`}
            style={({ pressed }) => [styles.coverWrap, pressed && styles.coverPressed]}
          >
            <BookCover name={book.name} coverUrl={book.coverUrl} size="hero" />
          </Pressable>
        </View>

        {book.progressPercent !== null ? (
          <View style={styles.progressSection}>
            <ProgressBar
              progress={Math.max(book.progressPercent > 0 ? 3 : 0, book.progressPercent)}
              height={5}
              color={colors.accent}
              trackColor="rgba(245, 242, 235, 0.16)"
              accessibilityLabel={`Progresso de leitura: ${book.progressPercent}%`}
            />
          </View>
        ) : null}

        <Pressable
          onPress={handleOpen}
          accessibilityRole="button"
          accessibilityLabel={`${ctaLabel}: ${book.name}`}
          style={({ pressed }) => [styles.ctaButton, pressed && styles.ctaButtonPressed]}
        >
          <Play size={18} color={colors.accentForeground} fill={colors.accentForeground} />
          <Text style={styles.ctaText}>{ctaLabel}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
    position: 'relative',
  },
  scrimContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.base,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.base,
  },
  infoColumn: {
    flex: 1,
    gap: spacing.sm,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  eyebrowDot: {
    width: 7,
    height: 7,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  eyebrowText: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.ink,
    opacity: 0.9,
    flexShrink: 1,
  },
  title: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.xl + 2,
    lineHeight: 30,
    color: colors.ink,
  },
  metaList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xxs,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: typography.sizes.xs,
    color: colors.ink,
    opacity: 0.86,
  },
  metaDot: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  percentText: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: colors.accent,
  },
  coverWrap: {
    borderRadius: radii.xs,
    ...shadows.floating,
  },
  coverPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.97 }],
  },
  progressSection: {
    marginTop: spacing.xxs,
  },
  ctaButton: {
    minHeight: touchTargets.buttonHeight,
    width: '100%',
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  ctaButtonPressed: {
    backgroundColor: colors.accentPressed,
    transform: [{ scale: 0.985 }],
  },
  ctaText: {
    fontSize: typography.sizes.md,
    fontWeight: '700',
    color: colors.accentForeground,
  },
})
