import React from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import { Pencil, X } from 'lucide-react-native'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import {
  BOOKMARK_CATEGORIES,
  type BookmarkCategoryConfig,
  type BookmarkCategoryId,
} from '@/types'

export interface HighlighterBarProps {
  activePen: BookmarkCategoryId | null
  onSelectPen: (categoryId: BookmarkCategoryId | null) => void
  style?: StyleProp<ViewStyle>
}

export function HighlighterBar({ activePen, onSelectPen, style }: HighlighterBarProps) {
  const activeConfig: BookmarkCategoryConfig | undefined = BOOKMARK_CATEGORIES.find(
    (c) => c.id === activePen
  )

  const handleTogglePen = (categoryId: BookmarkCategoryId) => {
    void Haptics.selectionAsync().catch(() => {})
    onSelectPen(activePen === categoryId ? null : categoryId)
  }

  const handleExitPen = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    onSelectPen(null)
  }

  return (
    <View style={[styles.container, style]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {BOOKMARK_CATEGORIES.map((cat) => {
          const isActive = activePen === cat.id
          return (
            <Pressable
              key={cat.id}
              onPress={() => handleTogglePen(cat.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={`Destacar como ${cat.label}: ${cat.description}`}
              style={({ pressed }) => [
                styles.pill,
                isActive && {
                  backgroundColor: cat.bgColor,
                  borderColor: cat.borderColor,
                },
                pressed && styles.pillPressed,
              ]}
            >
              <View style={[styles.colorDot, { backgroundColor: cat.color }]} />
              <Pencil size={14} color={cat.color} />
              <Text
                style={[
                  styles.pillLabel,
                  isActive && { color: colors.ink, fontWeight: '700' },
                ]}
              >
                {cat.label}
              </Text>
            </Pressable>
          )
        })}

        {activeConfig ? (
          <Pressable
            onPress={handleExitPen}
            accessibilityRole="button"
            accessibilityLabel="Sair do modo marca-texto"
            style={({ pressed }) => [
              styles.exitPill,
              pressed && styles.pillPressed,
            ]}
          >
            <Text style={styles.exitLabel}>Sair</Text>
            <X size={14} color={colors.accent} />
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    paddingVertical: spacing.xs,
  },
  scrollContent: {
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  pill: {
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  pillPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
  colorDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
  },
  pillLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.muted,
  },
  exitPill: {
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(224, 159, 76, 0.4)',
    backgroundColor: colors.accentMuted,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  exitLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    color: colors.accent,
  },
})
