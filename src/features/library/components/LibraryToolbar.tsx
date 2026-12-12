import React from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { Grid2X2, List, Search, X } from 'lucide-react-native'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { formatBookCount } from '@/shared/utils/format'

export type LibraryFilter = 'all' | 'in-progress' | 'completed'
export type LibraryView = 'list' | 'grid'

export interface LibraryToolbarProps {
  query: string
  onQueryChange: (query: string) => void
  filter: LibraryFilter
  onFilterChange: (filter: LibraryFilter) => void
  view: LibraryView
  onViewChange: (view: LibraryView) => void
  count: number
}

const FILTER_OPTIONS: { value: LibraryFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'in-progress', label: 'Em andamento' },
  { value: 'completed', label: 'Concluídos' },
]

export function LibraryToolbar({
  query,
  onQueryChange,
  filter,
  onFilterChange,
  view,
  onViewChange,
  count,
}: LibraryToolbarProps) {
  return (
    <View style={styles.container}>
      {/* Search Bar */}
      <View style={styles.searchBar}>
        <Search size={18} color={colors.muted} style={styles.searchIcon} />
        <TextInput
          value={query}
          onChangeText={onQueryChange}
          placeholder="Buscar na sua estante por título..."
          placeholderTextColor={colors.subtle}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="never"
          accessibilityLabel="Buscar livros por título"
          style={styles.searchInput}
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onQueryChange('')
            }}
            accessibilityRole="button"
            accessibilityLabel="Limpar busca"
            style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}
          >
            <X size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      {/* Segmented Filter Pills */}
      <View
        style={styles.filterGroup}
        accessibilityRole="radiogroup"
        accessibilityLabel="Filtrar biblioteca"
      >
        {FILTER_OPTIONS.map((option) => {
          const isActive = filter === option.value
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                onFilterChange(option.value)
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={`Filtrar por ${option.label}`}
              style={({ pressed }) => [
                styles.filterPill,
                isActive && styles.filterPillActive,
                pressed && styles.pressed,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[styles.filterPillText, isActive && styles.filterPillTextActive]}
              >
                {option.label}
              </Text>
            </Pressable>
          )
        })}
      </View>

      {/* Count & List/Grid Toggle */}
      <View style={styles.bottomRow}>
        <Text style={styles.countText} accessibilityLiveRegion="polite">
          {formatBookCount(count)}
        </Text>

        <View
          style={styles.viewToggleGroup}
          accessibilityRole="radiogroup"
          accessibilityLabel="Modo de visualização"
        >
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onViewChange('list')
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: view === 'list' }}
            accessibilityLabel="Visualização em lista"
            style={({ pressed }) => [
              styles.viewToggleButton,
              view === 'list' && styles.viewToggleButtonActive,
              pressed && styles.pressed,
            ]}
          >
            <List
              size={18}
              color={view === 'list' ? colors.accent : colors.muted}
            />
          </Pressable>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              onViewChange('grid')
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: view === 'grid' }}
            accessibilityLabel="Visualização em grade"
            style={({ pressed }) => [
              styles.viewToggleButton,
              view === 'grid' && styles.viewToggleButtonActive,
              pressed && styles.pressed,
            ]}
          >
            <Grid2X2
              size={18}
              color={view === 'grid' ? colors.accent : colors.muted}
            />
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  searchBar: {
    minHeight: touchTargets.buttonHeight,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
  },
  searchIcon: {
    marginRight: spacing.sm,
  },
  searchInput: {
    flex: 1,
    minHeight: touchTargets.buttonHeight,
    fontSize: typography.sizes.md,
    color: colors.ink,
    paddingVertical: spacing.sm,
  },
  clearButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
  },
  filterGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  filterPill: {
    flex: 1,
    minHeight: touchTargets.compactHeight,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.transparent,
  },
  filterPillActive: {
    backgroundColor: colors.elevated,
    borderColor: colors.border,
  },
  filterPillText: {
    fontSize: typography.sizes.sm,
    fontWeight: '500',
    color: colors.muted,
  },
  filterPillTextActive: {
    color: colors.ink,
    fontWeight: '600',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  countText: {
    fontSize: typography.sizes.sm,
    color: colors.muted,
    fontWeight: '500',
  },
  viewToggleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: 3,
    gap: 2,
  },
  viewToggleButton: {
    minWidth: touchTargets.compactHeight,
    minHeight: touchTargets.compactHeight,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.transparent,
  },
  viewToggleButtonActive: {
    backgroundColor: colors.elevated,
    borderColor: colors.border,
  },
  pressed: {
    opacity: 0.78,
  },
})
