import React from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import { AlertCircle, RotateCw, Sparkles, X } from 'lucide-react-native'
import {
  colors,
  radii,
  shadows,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import type { TutorExplanationData } from '../types'

export interface TutorExplanationCardProps {
  isLoading: boolean
  data: TutorExplanationData | null
  rawText: string | null
  error: string | null
  onRetry: () => void
  onClose: () => void
}

export function TutorExplanationCard({
  isLoading,
  data,
  rawText,
  error,
  onRetry,
  onClose,
}: TutorExplanationCardProps) {
  if (!isLoading && !data && !rawText && !error) {
    return null
  }

  return (
    <View style={styles.wrapper}>
      <View style={styles.card}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <View style={styles.iconBadge}>
              <Sparkles size={15} color={colors.accent} />
            </View>
            <Text style={styles.headerTitle}>Explicação do Tutor</Text>
          </View>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onClose()
            }}
            accessibilityRole="button"
            accessibilityLabel="Fechar explicação do tutor"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
          >
            <X size={16} color={colors.muted} />
          </Pressable>
        </View>

        {/* Body */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
        >
          {isLoading ? (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.loadingText}>
                O Tutor de IA está analisando o trecho no contexto do livro...
              </Text>
            </View>
          ) : error ? (
            <View style={styles.errorState}>
              <View style={styles.errorRow}>
                <AlertCircle size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  onRetry()
                }}
                accessibilityRole="button"
                accessibilityLabel="Tentar gerar explicação novamente"
                style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
              >
                <RotateCw size={15} color={colors.accentForeground} />
                <Text style={styles.retryBtnText}>Tentar novamente</Text>
              </Pressable>
            </View>
          ) : data ? (
            <View style={styles.body}>
              {data.headline ? (
                <Text style={styles.headline} selectable>
                  {data.headline}
                </Text>
              ) : null}

              {data.intro ? (
                <Text style={styles.intro} selectable>
                  {data.intro}
                </Text>
              ) : null}

              {data.bullets && data.bullets.length > 0 ? (
                <View style={styles.bulletList}>
                  {data.bullets.map((item, idx) => (
                    <View key={`${idx}-${item.label ?? 'bullet'}`} style={styles.bulletRow}>
                      <View style={styles.bulletDot} />
                      <Text style={styles.bulletText} selectable>
                        {item.label ? (
                          <Text style={styles.bulletLabel}>{item.label}: </Text>
                        ) : null}
                        {item.text}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {data.conclusion ? (
                <View style={styles.conclusionBox}>
                  <Text style={styles.conclusionText} selectable>
                    {data.conclusion}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : rawText ? (
            <Text style={styles.intro} selectable>
              {rawText}
            </Text>
          ) : null}
        </ScrollView>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    backgroundColor: colors.background,
  },
  card: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.card,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconBadge: {
    width: 28,
    height: 28,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.sm,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.full,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    maxHeight: 240,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  loadingState: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  loadingText: {
    flex: 1,
    color: colors.muted,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
  },
  errorState: {
    gap: spacing.md,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.base,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
  },
  retryBtnText: {
    color: colors.accentForeground,
    fontSize: typography.sizes.sm,
    fontWeight: '700',
  },
  body: {
    gap: spacing.sm + 2,
  },
  headline: {
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.md,
    lineHeight: 22,
  },
  intro: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    lineHeight: 21,
    opacity: 0.92,
  },
  bulletList: {
    gap: spacing.sm,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
    marginTop: 7,
  },
  bulletText: {
    flex: 1,
    color: colors.ink,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
    opacity: 0.92,
  },
  bulletLabel: {
    color: colors.ink,
    fontWeight: '700',
  },
  conclusionBox: {
    backgroundColor: colors.elevated,
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  conclusionText: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.72,
  },
})
