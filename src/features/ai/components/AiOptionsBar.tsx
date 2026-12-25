import React from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import {
  Highlighter,
  Languages,
  Maximize2,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react-native'
import {
  colors,
  radii,
  shadows,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import type {
  TranslationSourceLang,
  TranslationStatus,
} from '../types'

export interface AiOptionsBarProps {
  selectedText: string
  isSentenceExpanded?: boolean
  isExplaining: boolean
  hasExplanation: boolean
  translationStatus: TranslationStatus
  translatedText: string | null
  translationError: string | null
  sourceLang: TranslationSourceLang
  onHighlight: () => void
  onExplain: () => void
  onTranslate: () => void
  onRetryTranslate: () => void
  onToggleSourceLang: () => void
  onExpandSentence: () => void
  onClose: () => void
}

export function AiOptionsBar({
  selectedText,
  isSentenceExpanded = false,
  isExplaining,
  hasExplanation,
  translationStatus,
  translatedText,
  translationError,
  sourceLang,
  onHighlight,
  onExplain,
  onTranslate,
  onRetryTranslate,
  onToggleSourceLang,
  onExpandSentence,
  onClose,
}: AiOptionsBarProps) {
  const showTranslationCard = translationStatus !== 'idle'
  const isTranslating = translationStatus === 'loading'

  return (
    <View style={styles.wrapper}>
      {/* Inline Translation Card */}
      {showTranslationCard ? (
        <View style={styles.translationCard}>
          <View style={styles.translationHeader}>
            <View style={styles.translationTitleRow}>
              <Languages size={15} color={colors.accent} />
              <Text style={styles.translationTitle}>Tradução</Text>
            </View>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                onToggleSourceLang()
              }}
              accessibilityRole="button"
              accessibilityLabel="Alternar idioma de origem da tradução"
              style={({ pressed }) => [styles.langChip, pressed && styles.pressed]}
            >
              <Text style={styles.langChipText}>
                {sourceLang === 'en' ? 'EN → PT-BR' : 'Auto → PT-BR'}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.originalSnippet} numberOfLines={2}>
            “{selectedText}”
          </Text>

          {isTranslating ? (
            <View style={styles.translationLoading}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.translationLoadingText}>Traduzindo trecho...</Text>
            </View>
          ) : translationError ? (
            <View style={styles.translationErrorWrap}>
              <Text style={styles.translationErrorText}>{translationError}</Text>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  onRetryTranslate()
                }}
                accessibilityRole="button"
                accessibilityLabel="Tentar traduzir novamente"
                style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
              >
                <RotateCw size={14} color={colors.accent} />
                <Text style={styles.retryBtnText}>Tentar novamente</Text>
              </Pressable>
            </View>
          ) : translatedText ? (
            <Text style={styles.translatedResult} selectable>
              {translatedText}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Main Floating Options Bar */}
      <View style={styles.bar}>
        <View style={styles.previewRow}>
          <Text style={styles.previewText} numberOfLines={1}>
            “{selectedText}”
          </Text>

          {!isSentenceExpanded ? (
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                onExpandSentence()
              }}
              accessibilityRole="button"
              accessibilityLabel="Expandir seleção para a frase inteira"
              style={({ pressed }) => [styles.sentenceChip, pressed && styles.pressed]}
            >
              <Maximize2 size={12} color={colors.accent} />
              <Text style={styles.sentenceChipText}>Frase</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onClose()
            }}
            accessibilityRole="button"
            accessibilityLabel="Fechar barra de opções de IA"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
          >
            <X size={16} color={colors.muted} />
          </Pressable>
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onHighlight()
            }}
            accessibilityRole="button"
            accessibilityLabel="Salvar marcação do trecho"
            style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
          >
            <Highlighter size={16} color={colors.ink} />
            <Text style={styles.actionText} numberOfLines={1}>
              Marcação
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onExplain()
            }}
            disabled={isExplaining}
            accessibilityRole="button"
            accessibilityLabel="Explicar trecho com Tutor de IA"
            style={({ pressed }) => [
              styles.actionBtn,
              styles.actionBtnPrimary,
              (hasExplanation || isExplaining) && styles.actionBtnActive,
              pressed && styles.pressed,
            ]}
          >
            {isExplaining ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Sparkles size={16} color={colors.accent} />
            )}
            <Text
              style={[styles.actionText, styles.actionTextAccent]}
              numberOfLines={1}
            >
              {isExplaining ? 'Explicando…' : 'Explicar com IA'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onTranslate()
            }}
            disabled={isTranslating}
            accessibilityRole="button"
            accessibilityLabel="Traduzir trecho selecionado"
            style={({ pressed }) => [
              styles.actionBtn,
              showTranslationCard && styles.actionBtnActive,
              pressed && styles.pressed,
            ]}
          >
            {isTranslating ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Languages
                size={16}
                color={showTranslationCard ? colors.accent : colors.ink}
              />
            )}
            <Text
              style={[
                styles.actionText,
                showTranslationCard && styles.actionTextAccent,
              ]}
              numberOfLines={1}
            >
              Traduzir
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
    backgroundColor: colors.background,
  },
  bar: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    ...shadows.card,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  previewText: {
    flex: 1,
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontStyle: 'italic',
  },
  sentenceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sentenceChipText: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.full,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  actionBtn: {
    flex: 1,
    minHeight: touchTargets.minIOS,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  actionBtnPrimary: {
    borderColor: colors.border,
  },
  actionBtnActive: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  actionText: {
    color: colors.ink,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  actionTextAccent: {
    color: colors.accent,
  },
  translationCard: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.xs + 2,
    ...shadows.card,
  },
  translationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  translationTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  translationTitle: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '700',
  },
  langChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.full,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  langChipText: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
  },
  originalSnippet: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontStyle: 'italic',
  },
  translationLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  translationLoadingText: {
    color: colors.muted,
    fontSize: typography.sizes.sm,
  },
  translatedResult: {
    color: colors.ink,
    fontSize: typography.sizes.md,
    lineHeight: 22,
    fontWeight: '500',
  },
  translationErrorWrap: {
    gap: spacing.sm,
    paddingTop: spacing.xxs,
  },
  translationErrorText: {
    color: colors.danger,
    fontSize: typography.sizes.sm,
    lineHeight: 19,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.accentMuted,
  },
  retryBtnText: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.72,
  },
})
