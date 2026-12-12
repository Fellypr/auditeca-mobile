import React, { useEffect, useState } from 'react'
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, Clock, Globe, LogOut, CheckCircle2, Sparkles } from 'lucide-react-native'
import { colors, radii, spacing, typography } from '@/shared/theme/tokens'
import { AppButton, AppInput } from '@/shared/components'
import { apiFetch, DEFAULT_API_URL, getApiBaseUrl, setApiBaseUrl } from '@/shared/api/client'
import { buildDashboardBooks, formatBookCount, formatDuration, getBookReadingState } from '@/shared/utils/format'
import { useAuthStore } from '@/features/auth/store'
import type { BookRecord, ProgressRecord } from '@/types'

function getInitials(name?: string | null): string {
  if (!name) return 'AU'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

export default function ProfileScreen() {
  const user = useAuthStore((state) => state.user)
  const signOut = useAuthStore((state) => state.signOut)

  const [apiUrl, setApiUrl] = useState('')
  const [savingUrl, setSavingUrl] = useState(false)
  const [urlFeedback, setUrlFeedback] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    void getApiBaseUrl().then((url) => setApiUrl(url || DEFAULT_API_URL))
  }, [])

  const { data: stats } = useQuery({
    queryKey: ['profile-stats', user?.id],
    enabled: Boolean(user),
    staleTime: 60_000,
    queryFn: async () => {
      try {
        const [booksRes, progressRes] = await Promise.all([
          apiFetch<{ books?: BookRecord[]; book?: BookRecord | null } | BookRecord[]>('/api/books?all=1'),
          apiFetch<{ progress?: ProgressRecord[] } | ProgressRecord[]>('/api/progress?all=1').catch(() => []),
        ])
        const books = Array.isArray(booksRes)
          ? booksRes
          : Array.isArray(booksRes?.books)
            ? booksRes.books
            : booksRes?.book
              ? [booksRes.book]
              : []
        const progress = Array.isArray(progressRes) ? progressRes : progressRes?.progress ?? []
        const dashboardBooks = buildDashboardBooks(books, progress)
        const totalListened = dashboardBooks.reduce((acc, b) => acc + (b.listenedSeconds || 0), 0)
        const completedCount = dashboardBooks.filter((b) => getBookReadingState(b) === 'completed').length

        return {
          totalBooks: dashboardBooks.length,
          completedCount,
          totalListened,
        }
      } catch {
        return {
          totalBooks: 0,
          completedCount: 0,
          totalListened: 0,
        }
      }
    },
  })

  const handleSaveApiUrl = async () => {
    const trimmed = apiUrl.trim()
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
      setUrlFeedback('Informe uma URL válida iniciando com http:// ou https://')
      return
    }
    setSavingUrl(true)
    setUrlFeedback(null)
    try {
      const saved = await setApiBaseUrl(trimmed)
      setApiUrl(saved)
      setUrlFeedback('Endereço do servidor atualizado com sucesso.')
    } finally {
      setSavingUrl(false)
    }
  }

  const executeSignOut = async () => {
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      setSigningOut(false)
    }
  }

  const handleSignOut = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm('Deseja encerrar sua sessão neste dispositivo?')) {
        void executeSignOut()
      }
      return
    }

    Alert.alert(
      'Sair da conta',
      'Deseja encerrar sua sessão neste dispositivo?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sair',
          style: 'destructive',
          onPress: () => {
            void executeSignOut()
          },
        },
      ]
    )
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.screenTitle}>Perfil</Text>

        <View style={styles.userCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{getInitials(user?.name)}</Text>
          </View>
          <View style={styles.userInfo}>
            <Text style={styles.userName} numberOfLines={1}>
              {user?.name || 'Leitor Auditeca'}
            </Text>
            <Text style={styles.userEmail} numberOfLines={1}>
              {user?.email || 'Modo demonstração'}
            </Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Sparkles size={16} color={colors.accent} />
          <Text style={styles.sectionTitle}>Estatísticas de Leitura</Text>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <BookOpen size={20} color={colors.accent} />
            <Text style={styles.statValue}>{stats?.totalBooks ?? 0}</Text>
            <Text style={styles.statLabel}>
              {formatBookCount(stats?.totalBooks ?? 0).replace(/^\d+\s*/, '')}
            </Text>
          </View>

          <View style={styles.statCard}>
            <Clock size={20} color={colors.info} />
            <Text style={[styles.statValue, typography.tabularNums]}>
              {formatDuration(stats?.totalListened ?? 0)}
            </Text>
            <Text style={styles.statLabel}>Tempo ouvido</Text>
          </View>

          <View style={styles.statCard}>
            <CheckCircle2 size={20} color={colors.success} />
            <Text style={styles.statValue}>{stats?.completedCount ?? 0}</Text>
            <Text style={styles.statLabel}>Concluídos</Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Globe size={16} color={colors.accent} />
          <Text style={styles.sectionTitle}>Servidor Auditeca</Text>
        </View>

        <View style={styles.configCard}>
          <AppInput
            label="URL da API"
            value={apiUrl}
            onChangeText={(text) => {
              setApiUrl(text)
              setUrlFeedback(null)
            }}
            placeholder={DEFAULT_API_URL}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            helperText={urlFeedback ?? 'Usada para sincronizar biblioteca, progresso e marcadores.'}
          />
          <AppButton
            title="Salvar endereço"
            variant="secondary"
            loading={savingUrl}
            onPress={handleSaveApiUrl}
            style={styles.saveButton}
          />
        </View>

        <View style={styles.footerSection}>
          <AppButton
            title="Sair da conta"
            variant="danger"
            fullWidth
            loading={signingOut}
            onPress={handleSignOut}
            leftIcon={<LogOut size={18} color={colors.danger} />}
          />
          <Text style={styles.versionText}>Auditeca Mobile • v1.0.0</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.base,
    paddingBottom: 120,
    gap: spacing.lg,
  },
  screenTitle: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.xxl,
    color: colors.ink,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.base,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    borderWidth: 1.5,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.lg,
    color: colors.accent,
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.lg,
    color: colors.ink,
  },
  userEmail: {
    fontSize: typography.sizes.sm,
    color: colors.muted,
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  sectionTitle: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.md,
    color: colors.ink,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.base,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    gap: spacing.xs,
  },
  statValue: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.lg,
    color: colors.ink,
    marginTop: spacing.xs,
  },
  statLabel: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
    textAlign: 'center',
  },
  configCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.base,
    gap: spacing.md,
  },
  saveButton: {
    alignSelf: 'flex-start',
  },
  footerSection: {
    marginTop: spacing.sm,
    gap: spacing.md,
    alignItems: 'center',
  },
  versionText: {
    fontSize: typography.sizes.xs,
    color: colors.subtle,
  },
})
