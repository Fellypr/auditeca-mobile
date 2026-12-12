import React, { useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import {
  ArrowUpRight,
  Check,
  Edit3,
  MessageSquarePlus,
  Trash2,
} from 'lucide-react-native'
import { AppButton, AppInput, BottomSheetModal } from '@/shared/components'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import {
  getCategoryConfig,
  type BookmarkItem,
  type UpdateBookmarkPayload,
} from '@/types'

export interface BookmarkDetailSheetProps {
  bookmark: BookmarkItem | null
  onClose: () => void
  onGoToBookmark: (bookmark: BookmarkItem) => void
  onUpdateBookmark: (payload: UpdateBookmarkPayload) => Promise<void> | void
  onDeleteBookmark: (id: string) => Promise<void> | void
}

interface BookmarkDetailContentProps {
  bookmark: BookmarkItem
  markerColor: string
  onClose: () => void
  onGoToBookmark: (bookmark: BookmarkItem) => void
  onUpdateBookmark: (payload: UpdateBookmarkPayload) => Promise<void> | void
  onDeleteBookmark: (id: string) => Promise<void> | void
}

function BookmarkDetailContent({
  bookmark,
  markerColor,
  onClose,
  onGoToBookmark,
  onUpdateBookmark,
  onDeleteBookmark,
}: BookmarkDetailContentProps) {
  const [editingTitle, setEditingTitle] = useState(false)
  const [editingNote, setEditingNote] = useState(false)
  const [titleValue, setTitleValue] = useState(bookmark.title || '')
  const [noteValue, setNoteValue] = useState(bookmark.note || '')
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  const handleSaveTitle = async () => {
    if (isSaving) return
    setIsSaving(true)
    try {
      await onUpdateBookmark({
        id: bookmark.id,
        title: titleValue.trim() || null,
      })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      setEditingTitle(false)
    } finally {
      setIsSaving(false)
    }
  }

  const handleSaveNote = async () => {
    if (isSaving) return
    setIsSaving(true)
    try {
      await onUpdateBookmark({
        id: bookmark.id,
        note: noteValue.trim() || null,
      })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      setEditingNote(false)
    } finally {
      setIsSaving(false)
    }
  }

  const confirmDelete = () => {
    if (isDeleting) return
    if (Platform.OS === 'web') {
      const confirmed =
        typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm('Deseja remover este marcador permanentemente?')
          : true
      if (confirmed) {
        void executeDelete()
      }
      return
    }
    Alert.alert(
      'Excluir marcador',
      'Deseja remover este marcador permanentemente?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => {
            void executeDelete()
          },
        },
      ]
    )
  }

  const executeDelete = async () => {
    if (isDeleting) return
    setIsDeleting(true)
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
      await onDeleteBookmark(bookmark.id)
      onClose()
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <View style={styles.container}>
      {/* Title or Inline Title Editor */}
      {editingTitle ? (
        <View style={styles.editorBlock}>
          <AppInput
            label="Título do marcador"
            value={titleValue}
            onChangeText={setTitleValue}
            placeholder="Ex: Ideia central do capítulo"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => void handleSaveTitle()}
          />
          <View style={styles.editorActions}>
            <AppButton
              title="Cancelar"
              variant="ghost"
              size="sm"
              onPress={() => {
                setTitleValue(bookmark.title || '')
                setEditingTitle(false)
              }}
              disabled={isSaving}
            />
            <AppButton
              title="Salvar título"
              variant="primary"
              size="sm"
              loading={isSaving}
              leftIcon={<Check size={15} color={colors.accentForeground} />}
              onPress={() => void handleSaveTitle()}
            />
          </View>
        </View>
      ) : (
        <View style={styles.titleBlock}>
          <Text style={styles.bookmarkTitle}>
            {bookmark.title || bookmark.chapter || 'Marcador salvo'}
          </Text>
        </View>
      )}

      {/* Highlighted Quote */}
      <View style={[styles.quoteCard, { borderLeftColor: markerColor }]}>
        <Text style={styles.quoteText}>“{bookmark.selectedText}”</Text>
      </View>

      {/* Note or Inline Note Editor */}
      {editingNote ? (
        <View style={styles.editorBlock}>
          <AppInput
            label="Sua anotação"
            value={noteValue}
            onChangeText={setNoteValue}
            placeholder="Escreva sua anotação sobre este trecho..."
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            autoFocus
            style={styles.noteInput}
          />
          <View style={styles.editorActions}>
            <AppButton
              title="Cancelar"
              variant="ghost"
              size="sm"
              onPress={() => {
                setNoteValue(bookmark.note || '')
                setEditingNote(false)
              }}
              disabled={isSaving}
            />
            <AppButton
              title="Salvar nota"
              variant="primary"
              size="sm"
              loading={isSaving}
              leftIcon={<Check size={15} color={colors.accentForeground} />}
              onPress={() => void handleSaveNote()}
            />
          </View>
        </View>
      ) : bookmark.note ? (
        <View style={styles.noteCard}>
          <Text style={styles.noteEyebrow}>ANOTAÇÃO</Text>
          <Text style={styles.noteText}>{bookmark.note}</Text>
        </View>
      ) : null}

      {/* 4 Required Actions */}
      <View style={styles.actionsSection}>
        <Pressable
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
            onGoToBookmark(bookmark)
            onClose()
          }}
          accessibilityRole="button"
          accessibilityLabel="Ir para o trecho"
          style={({ pressed }) => [
            styles.actionRow,
            styles.actionRowPrimary,
            pressed && styles.actionPressed,
          ]}
        >
          <ArrowUpRight size={18} color={colors.accent} />
          <Text style={styles.actionTextPrimary}>Ir para o trecho</Text>
        </Pressable>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {})
            setEditingNote(false)
            setEditingTitle(true)
          }}
          accessibilityRole="button"
          accessibilityLabel="Editar título"
          style={({ pressed }) => [styles.actionRow, pressed && styles.actionPressed]}
        >
          <Edit3 size={18} color={colors.muted} />
          <Text style={styles.actionText}>Editar título</Text>
        </Pressable>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {})
            setEditingTitle(false)
            setEditingNote(true)
          }}
          accessibilityRole="button"
          accessibilityLabel={bookmark.note ? 'Editar anotação' : 'Adicionar anotação'}
          style={({ pressed }) => [styles.actionRow, pressed && styles.actionPressed]}
        >
          <MessageSquarePlus size={18} color={colors.muted} />
          <Text style={styles.actionText}>
            {bookmark.note ? 'Editar anotação' : 'Adicionar anotação'}
          </Text>
        </Pressable>

        <Pressable
          onPress={confirmDelete}
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityLabel="Excluir marcador"
          style={({ pressed }) => [
            styles.actionRow,
            styles.actionRowDanger,
            pressed && styles.actionPressed,
          ]}
        >
          {isDeleting ? (
            <ActivityIndicator size="small" color={colors.danger} />
          ) : (
            <Trash2 size={18} color={colors.danger} />
          )}
          <Text style={styles.actionTextDanger}>Excluir marcador</Text>
        </Pressable>
      </View>
    </View>
  )
}

export function BookmarkDetailSheet({
  bookmark,
  onClose,
  onGoToBookmark,
  onUpdateBookmark,
  onDeleteBookmark,
}: BookmarkDetailSheetProps) {
  const cat = getCategoryConfig(bookmark?.category)
  const markerColor = bookmark?.color || cat.color

  return (
    <BottomSheetModal
      visible={Boolean(bookmark)}
      onClose={onClose}
      title={cat.label}
      subtitle={
        bookmark
          ? `${bookmark.pageNumber ? `Página ${bookmark.pageNumber}` : 'Sem página'}${
              bookmark.section ? ` · ${bookmark.section}` : ''
            }`
          : undefined
      }
      headerRight={
        <View style={[styles.headerDot, { backgroundColor: markerColor }]} />
      }
      maxHeight="85%"
    >
      {bookmark ? (
        <BookmarkDetailContent
          key={bookmark.id}
          bookmark={bookmark}
          markerColor={markerColor}
          onClose={onClose}
          onGoToBookmark={onGoToBookmark}
          onUpdateBookmark={onUpdateBookmark}
          onDeleteBookmark={onDeleteBookmark}
        />
      ) : null}
    </BottomSheetModal>
  )
}

const styles = StyleSheet.create({
  headerDot: {
    width: 12,
    height: 12,
    borderRadius: radii.full,
    marginRight: spacing.xs,
  },
  container: {
    gap: spacing.base,
  },
  titleBlock: {
    gap: spacing.xs,
  },
  bookmarkTitle: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.lg,
    color: colors.ink,
    lineHeight: 24,
  },
  quoteCard: {
    backgroundColor: colors.elevated,
    borderLeftWidth: 3,
    borderRadius: radii.md,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
  },
  quoteText: {
    fontFamily: typography.fontSerif,
    fontSize: typography.sizes.md,
    fontStyle: 'italic',
    color: colors.ink,
    lineHeight: 22,
  },
  noteCard: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  noteEyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: colors.accent,
  },
  noteText: {
    fontSize: typography.sizes.sm,
    color: colors.ink,
    lineHeight: 20,
  },
  editorBlock: {
    gap: spacing.sm,
  },
  noteInput: {
    minHeight: 92,
  },
  editorActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  actionsSection: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
    gap: spacing.xs + 2,
  },
  actionRow: {
    minHeight: touchTargets.buttonHeight,
    borderRadius: radii.md,
    paddingHorizontal: spacing.base,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surfaceAlt,
  },
  actionRowPrimary: {
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: 'rgba(224, 159, 76, 0.35)',
  },
  actionRowDanger: {
    backgroundColor: colors.dangerMuted,
  },
  actionPressed: {
    opacity: 0.78,
  },
  actionTextPrimary: {
    fontSize: typography.sizes.md,
    fontWeight: '700',
    color: colors.accent,
  },
  actionText: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    color: colors.ink,
  },
  actionTextDanger: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    color: colors.danger,
  },
})
