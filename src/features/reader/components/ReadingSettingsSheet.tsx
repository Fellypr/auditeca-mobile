import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { AlignLeft, Minus, Plus } from 'lucide-react-native'
import { BookIcon, BottomSheetModal } from '@/shared/components'
import {
  colors,
  radii,
  readingThemes,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import type { HighlightStyle, ReaderViewMode, ReadingTheme } from '@/types'
import {
  useReaderStore,
  type PdfZoomPreset,
  type ReaderFontFamily,
} from '../store'

export interface ReadingSettingsSheetProps {
  visible: boolean
  onClose: () => void
  hasPdf: boolean
}

const FONT_OPTIONS: { id: ReaderFontFamily; label: string }[] = [
  { id: 'System', label: 'Sistema' },
  { id: 'Georgia', label: 'Georgia' },
  { id: 'RobotoSlab', label: 'Roboto Slab' },
  { id: 'Monospace', label: 'Mono' },
]

const ZOOM_OPTIONS: { value: PdfZoomPreset; label: string }[] = [
  { value: 1.0, label: '100%' },
  { value: 1.12, label: '112%' },
  { value: 1.25, label: '125%' },
]

const HIGHLIGHT_OPTIONS: { id: HighlightStyle; label: string; desc: string }[] = [
  { id: 'blue', label: 'Azul suave', desc: 'Destaque translúcido' },
  { id: 'underline', label: 'Sublinhado', desc: 'Linha âmbar sob a palavra' },
  { id: 'focus', label: 'Foco âmbar', desc: 'Realce editorial intenso' },
]

const THEME_IDS: ReadingTheme[] = ['sepia', 'light', 'night']

export function ReadingSettingsSheet({
  visible,
  onClose,
  hasPdf,
}: ReadingSettingsSheetProps) {
  const theme = useReaderStore((s) => s.theme)
  const font = useReaderStore((s) => s.font)
  const fontSize = useReaderStore((s) => s.fontSize)
  const highlight = useReaderStore((s) => s.highlight)
  const viewMode = useReaderStore((s) => s.viewMode)
  const pdfZoom = useReaderStore((s) => s.pdfZoom)

  const setTheme = useReaderStore((s) => s.setTheme)
  const setFont = useReaderStore((s) => s.setFont)
  const increaseFontSize = useReaderStore((s) => s.increaseFontSize)
  const decreaseFontSize = useReaderStore((s) => s.decreaseFontSize)
  const setHighlight = useReaderStore((s) => s.setHighlight)
  const setViewMode = useReaderStore((s) => s.setViewMode)
  const setPdfZoom = useReaderStore((s) => s.setPdfZoom)

  const selectWithHaptic = <T,>(fn: (val: T) => void, val: T) => {
    void Haptics.selectionAsync().catch(() => {})
    fn(val)
  }

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      title="Aparência de leitura"
      subtitle="Personalize folha, tipografia e destaque"
    >
      <View style={styles.sections}>
        {/* Modo de Visualização */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Modo de visualização</Text>
          <View style={styles.segmentedRow}>
            <Pressable
              disabled={!hasPdf}
              onPress={() => selectWithHaptic<ReaderViewMode>(setViewMode, 'sheet')}
              accessibilityRole="button"
              accessibilityState={{ selected: hasPdf && viewMode === 'sheet', disabled: !hasPdf }}
              style={[
                styles.segmentBtn,
                hasPdf && viewMode === 'sheet' && styles.segmentBtnActive,
                !hasPdf && styles.segmentBtnDisabled,
              ]}
            >
              <BookIcon
                size={16}
                tintColor={hasPdf && viewMode === 'sheet' ? colors.accentForeground : undefined}
                opacity={hasPdf && viewMode === 'sheet' ? 1 : 0.72}
              />
              <Text
                style={[
                  styles.segmentText,
                  hasPdf && viewMode === 'sheet' && styles.segmentTextActive,
                ]}
              >
                Folha Real
              </Text>
            </Pressable>

            <Pressable
              onPress={() => selectWithHaptic<ReaderViewMode>(setViewMode, 'text')}
              accessibilityRole="button"
              accessibilityState={{ selected: !hasPdf || viewMode === 'text' }}
              style={[
                styles.segmentBtn,
                (!hasPdf || viewMode === 'text') && styles.segmentBtnActive,
              ]}
            >
              <AlignLeft
                size={16}
                color={!hasPdf || viewMode === 'text' ? colors.accentForeground : colors.muted}
              />
              <Text
                style={[
                  styles.segmentText,
                  (!hasPdf || viewMode === 'text') && styles.segmentTextActive,
                ]}
              >
                Texto Corrido
              </Text>
            </Pressable>
          </View>
          {!hasPdf ? (
            <Text style={styles.helperText}>
              Este audiolivro não possui PDF anexado. Usando Texto Corrido.
            </Text>
          ) : null}
        </View>

        {/* Zoom da Folha Real */}
        {hasPdf && viewMode === 'sheet' ? (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Zoom da página PDF</Text>
            <View style={styles.segmentedRow}>
              {ZOOM_OPTIONS.map((opt) => {
                const active = pdfZoom === opt.value
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => selectWithHaptic<PdfZoomPreset>(setPdfZoom, opt.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        active && styles.segmentTextActive,
                        typography.tabularNums,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
        ) : null}

        {/* Tema da Página */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Tema da página</Text>
          <View style={styles.themeRow}>
            {THEME_IDS.map((themeId) => {
              const t = readingThemes[themeId]
              const active = theme === themeId
              return (
                <Pressable
                  key={themeId}
                  onPress={() => selectWithHaptic<ReadingTheme>(setTheme, themeId)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Tema ${t.label}`}
                  style={[styles.themeCard, active && styles.themeCardActive]}
                >
                  <View
                    style={[
                      styles.themeSwatch,
                      { backgroundColor: t.background, borderColor: t.border },
                    ]}
                  >
                    <Text style={[styles.themeSwatchLetter, { color: t.text }]}>Aa</Text>
                  </View>
                  <Text
                    style={[styles.themeLabel, active && styles.themeLabelActive]}
                    numberOfLines={1}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>

        {/* Fonte & Tamanho */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionLabel}>Tamanho do texto</Text>
            <Text style={[styles.sizeValue, typography.tabularNums]}>{fontSize} pt</Text>
          </View>

          <View style={styles.fontSizeRow}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                decreaseFontSize()
              }}
              disabled={fontSize <= 16}
              accessibilityRole="button"
              accessibilityLabel="Diminuir fonte"
              style={({ pressed }) => [
                styles.stepperBtn,
                fontSize <= 16 && styles.segmentBtnDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Minus size={18} color={colors.ink} />
              <Text style={styles.stepperLabel}>A-</Text>
            </Pressable>

            <View style={styles.sizeBarTrack}>
              <View
                style={[
                  styles.sizeBarFill,
                  { width: `${((fontSize - 16) / (30 - 16)) * 100}%` },
                ]}
              />
            </View>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                increaseFontSize()
              }}
              disabled={fontSize >= 30}
              accessibilityRole="button"
              accessibilityLabel="Aumentar fonte"
              style={({ pressed }) => [
                styles.stepperBtn,
                fontSize >= 30 && styles.segmentBtnDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Plus size={18} color={colors.ink} />
              <Text style={styles.stepperLabel}>A+</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Família tipográfica</Text>
          <View style={styles.chipWrap}>
            {FONT_OPTIONS.map((opt) => {
              const active = font === opt.id
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => selectWithHaptic<ReaderFontFamily>(setFont, opt.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>

        {/* Estilo de Destaque da Palavra Ativa */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Destaque da palavra falada</Text>
          <View style={styles.highlightList}>
            {HIGHLIGHT_OPTIONS.map((opt) => {
              const active = highlight === opt.id
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => selectWithHaptic<HighlightStyle>(setHighlight, opt.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.highlightRow, active && styles.highlightRowActive]}
                >
                  <View style={styles.highlightTextCol}>
                    <Text style={[styles.highlightTitle, active && styles.highlightTitleActive]}>
                      {opt.label}
                    </Text>
                    <Text style={styles.highlightDesc}>{opt.desc}</Text>
                  </View>
                  <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                    {active ? <View style={styles.radioInner} /> : null}
                  </View>
                </Pressable>
              )
            })}
          </View>
        </View>
      </View>
    </BottomSheetModal>
  )
}

const styles = StyleSheet.create({
  sections: {
    gap: spacing.lg,
    paddingBottom: spacing.md,
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  sizeValue: {
    color: colors.accent,
    fontSize: typography.sizes.sm,
    fontWeight: '700',
  },
  helperText: {
    color: colors.subtle,
    fontSize: typography.sizes.xs,
  },
  segmentedRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  segmentBtn: {
    flex: 1,
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.sm,
  },
  segmentBtnActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  segmentBtnDisabled: {
    opacity: 0.4,
  },
  segmentText: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: colors.accentForeground,
    fontWeight: '700',
  },
  themeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  themeCard: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  themeCardActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  themeSwatch: {
    width: '100%',
    height: 44,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeSwatchLetter: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.lg,
  },
  themeLabel: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  themeLabelActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  fontSizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  stepperBtn: {
    minWidth: 72,
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  stepperLabel: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '700',
  },
  sizeBarTrack: {
    flex: 1,
    height: 6,
    borderRadius: radii.full,
    backgroundColor: colors.borderStrong,
    overflow: 'hidden',
  },
  sizeBarFill: {
    height: '100%',
    backgroundColor: colors.accent,
    borderRadius: radii.full,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    minHeight: touchTargets.minIOS,
    paddingHorizontal: spacing.base,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  chipText: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '600',
  },
  chipTextActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  highlightList: {
    gap: spacing.sm,
  },
  highlightRow: {
    minHeight: 54,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  highlightRowActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  highlightTextCol: {
    flex: 1,
    gap: 2,
  },
  highlightTitle: {
    color: colors.ink,
    fontSize: typography.sizes.sm + 1,
    fontWeight: '600',
  },
  highlightTitleActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  highlightDesc: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: radii.full,
    borderWidth: 2,
    borderColor: colors.subtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: colors.accent,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  pressed: {
    opacity: 0.72,
  },
})
