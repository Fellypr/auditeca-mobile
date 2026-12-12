import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { BookOpen, Plus, SearchX } from 'lucide-react-native'
import { AppButton } from '@/shared/components'
import { colors, radii, spacing, typography } from '@/shared/theme/tokens'

export interface LibraryEmptyStateProps {
  kind: 'library' | 'search' | 'filter'
  query?: string
  activeFilter?: string
  onAddBook: () => void
  onClearSearch: () => void
  onShowAll: () => void
}

export function LibraryEmptyState({
  kind,
  query,
  activeFilter,
  onAddBook,
  onClearSearch,
  onShowAll,
}: LibraryEmptyStateProps) {
  if (kind === 'library') {
    return (
      <View style={styles.card}>
        <View style={styles.iconBox}>
          <BookOpen size={30} color={colors.accent} />
        </View>

        <Text style={styles.title}>Sua estante aguarda o primeiro livro</Text>

        <Text style={styles.description}>
          Carregue um audiolivro com mapa de palavras sincronizado ou use inteligência
          artificial para narrar seus documentos PDF e DOCX automaticamente.
        </Text>

        <AppButton
          title="Adicionar primeiro livro"
          variant="primary"
          onPress={onAddBook}
          leftIcon={<Plus size={18} color={colors.accentForeground} />}
          style={styles.cta}
        />
      </View>
    )
  }

  const isSearch = kind === 'search'

  return (
    <View style={[styles.card, styles.cardCompact]}>
      <View style={[styles.iconBox, styles.iconBoxMuted]}>
        <SearchX size={26} color={colors.muted} />
      </View>

      <Text style={styles.titleCompact}>
        {isSearch
          ? `Nenhum título encontrado para "${query ?? ''}"`
          : `Nenhum livro ${activeFilter?.toLowerCase() ?? 'nesta categoria'}`}
      </Text>

      <Text style={styles.description}>
        {isSearch
          ? 'Verifique a ortografia do título digitado ou limpe a pesquisa para visualizar sua estante completa.'
          : 'Sua coleção não possui nenhum exemplar com este status no momento.'}
      </Text>

      <AppButton
        title={isSearch ? 'Limpar busca' : 'Ver todos os livros'}
        variant="secondary"
        onPress={isSearch ? onClearSearch : onShowAll}
        style={styles.cta}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: spacing.md,
  },
  cardCompact: {
    paddingVertical: spacing.xl,
  },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  iconBoxMuted: {
    width: 56,
    height: 56,
    borderColor: colors.borderStrong,
  },
  title: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.xl,
    lineHeight: 28,
    color: colors.ink,
    textAlign: 'center',
  },
  titleCompact: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.lg,
    lineHeight: 24,
    color: colors.ink,
    textAlign: 'center',
  },
  description: {
    fontSize: typography.sizes.sm,
    lineHeight: 20,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 320,
  },
  cta: {
    marginTop: spacing.xs,
  },
})
