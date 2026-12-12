import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { Play, RotateCcw, X } from 'lucide-react-native'
import { colors, radii, shadows, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatClock } from '@/shared/utils/format'

export interface ResumePromptBannerProps {
  savedSeconds: number
  onResume: () => void
  onStartFromBeginning: () => void
  onDismiss: () => void
}

export function ResumePromptBanner({
  savedSeconds,
  onResume,
  onStartFromBeginning,
  onDismiss,
}: ResumePromptBannerProps) {
  return (
    <View style={styles.container} accessibilityRole="alert">
      <View style={styles.topRow}>
        <View style={styles.textWrap}>
          <Text style={styles.title}>Continuar de onde parou?</Text>
          <Text style={[styles.subtitle, typography.tabularNums]}>
            Última posição salva em {formatClock(savedSeconds)}
          </Text>
        </View>
        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Fechar aviso de retomada"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
        >
          <X size={16} color={colors.muted} />
        </Pressable>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
            onResume()
          }}
          accessibilityRole="button"
          accessibilityLabel={`Continuar de ${formatClock(savedSeconds)}`}
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
        >
          <Play size={14} color={colors.accentForeground} fill={colors.accentForeground} />
          <Text style={styles.primaryBtnText}>Continuar</Text>
        </Pressable>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {})
            onStartFromBeginning()
          }}
          accessibilityRole="button"
          accessibilityLabel="Começar do início"
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
        >
          <RotateCcw size={14} color={colors.ink} />
          <Text style={styles.secondaryBtnText}>Do início</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: spacing.base,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.lg,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
    ...shadows.card,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.md,
  },
  subtitle: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  primaryBtn: {
    flex: 1,
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.md,
  },
  primaryBtnText: {
    color: colors.accentForeground,
    fontSize: typography.sizes.sm + 1,
    fontWeight: '700',
  },
  secondaryBtn: {
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.base,
  },
  secondaryBtnText: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.78,
  },
})
