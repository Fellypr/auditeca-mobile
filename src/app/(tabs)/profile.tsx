import React, { useEffect, useState } from 'react'
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useQuery } from '@tanstack/react-query'
import { Clock, Globe, HardDrive, LogOut, CheckCircle2, Sparkles, Trash2 } from 'lucide-react-native'
import { colors, radii, spacing, typography } from '@/shared/theme/tokens'
import { AppButton, AppInput, BookIcon, ProgressBar } from '@/shared/components'
import { apiFetch, DEFAULT_API_URL, getApiBaseUrl, setApiBaseUrl } from '@/shared/api/client'
import { buildDashboardBooks, formatBookCount, formatDuration, getBookReadingState } from '@/shared/utils/format'
import { useAuthStore } from '@/features/auth/store'
import {
  CACHE_LIMIT_PRESETS_MB,
  formatBytes,
  isNativeStorageSupported,
  useOfflineStore,
} from '@/features/offline'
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
  const [clearingCache, setClearingCache] = useState(false)
  const [cacheFeedback, setCacheFeedback] = useState<string | null>(null)

  const cacheUsedBytes = useOfflineStore((s) => s.cacheUsedBytes)
  const cacheCount = useOfflineStore((s) => s.cacheCount)
  const offlineUsedBytes = useOfflineStore((s) => s.offlineUsedBytes)
  const offlineCount = useOfflineStore((s) => s.offlineCount)
  const storageSettings = useOfflineStore((s) => s.settings)
  const clearAutoCache = useOfflineStore((s) => s.clearAutoCache)
  const setCacheLimitMb = useOfflineStore((s) => s.setCacheLimitMb)
  const setAutoCacheEnabled = useOfflineStore((s) => s.setAutoCacheEnabled)

  const cacheLimitMb = Math.round(storageSettings.cacheLimitBytes / (1024 * 1024))
  const cachePercent =
    storageSettings.cacheLimitBytes > 0
      ? Math.min(100, Math.round((cacheUsedBytes / storageSettings.cacheLimitBytes) * 100))
      : 0

  const handleClearCache = async () => {
    setClearingCache(true)
    setCacheFeedback(null)
    try {
      const reclaimed = await clearAutoCache()
      setCacheFeedback(
        reclaimed > 0
          ? `${formatBytes(reclaimed)} de cache temporário liberados.`
          : 'Nenhum arquivo elegível para limpeza (livro em reprodução é protegido).'
      )
    } finally {
      setClearingCache(false)
    }
  }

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
            <BookIcon size={22} />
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

        {isNativeStorageSupported() ? (
          <>
            <View style={styles.sectionHeader}>
              <HardDrive size={16} color={colors.accent} />
              <Text style={styles.sectionTitle}>Armazenamento & Offline</Text>
            </View>

            <View style={styles.configCard}>
              <View style={styles.storageRow}>
                <View style={styles.storageCol}>
                  <Text style={styles.storageLabel}>Cache automático (LRU)</Text>
                  <Text style={[styles.storageValue, typography.tabularNums]}>
                    {formatBytes(cacheUsedBytes)} / {formatBytes(storageSettings.cacheLimitBytes)}
                  </Text>
                  <Text style={styles.storageSub}>
                    {formatBookCount(cacheCount)} em cache temporário
                  </Text>
                </View>
                <View style={styles.storageColRight}>
                  <Text style={styles.storageLabel}>Downloads offline</Text>
                  <Text style={[styles.storageValueSuccess, typography.tabularNums]}>
                    {formatBytes(offlineUsedBytes)}
                  </Text>
                  <Text style={styles.storageSub}>
                    {formatBookCount(offlineCount)} protegidos
                  </Text>
                </View>
              </View>

              <ProgressBar
                progress={cachePercent}
                height={6}
                color={cachePercent >= 90 ? colors.warning : colors.accent}
                trackColor={colors.elevated}
              />

              <View style={styles.switchRow}>
                <View style={styles.switchTextWrap}>
                  <Text style={styles.switchTitle}>Cache automático em segundo plano</Text>
                  <Text style={styles.switchDesc}>
                    Baixa o áudio enquanto você ouve por streaming para evitar novas requisições.
                  </Text>
                </View>
                <Switch
                  value={storageSettings.autoCacheEnabled}
                  onValueChange={(val) => {
                    setCacheFeedback(null)
                    void setAutoCacheEnabled(val)
                  }}
                  trackColor={{ false: colors.borderStrong, true: colors.accentMuted }}
                  thumbColor={storageSettings.autoCacheEnabled ? colors.accent : colors.muted}
                />
              </View>

              <View style={styles.limitSection}>
                <Text style={styles.storageLabel}>Limite do cache automático</Text>
                <View style={styles.limitRow}>
                  {CACHE_LIMIT_PRESETS_MB.map((presetMb) => {
                    const active = cacheLimitMb === presetMb
                    return (
                      <Pressable
                        key={presetMb}
                        onPress={() => {
                          setCacheFeedback(null)
                          void setCacheLimitMb(presetMb)
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[styles.limitChip, active && styles.limitChipActive]}
                      >
                        <Text
                          style={[
                            styles.limitChipText,
                            active && styles.limitChipTextActive,
                            typography.tabularNums,
                          ]}
                        >
                          {presetMb >= 1024 ? `${presetMb / 1024} GB` : `${presetMb} MB`}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              </View>

              {cacheFeedback ? <Text style={styles.cacheFeedback}>{cacheFeedback}</Text> : null}

              <AppButton
                title="Limpar cache temporário"
                variant="secondary"
                loading={clearingCache}
                disabled={cacheUsedBytes === 0}
                onPress={() => void handleClearCache()}
                leftIcon={<Trash2 size={16} color={colors.ink} />}
                style={styles.saveButton}
              />
              <Text style={styles.storageHint}>
                Downloads manuais marcados para ouvir offline nunca são apagados pela limpeza automática.
              </Text>
            </View>
          </>
        ) : null}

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
  storageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  storageCol: {
    flex: 1,
    gap: 2,
  },
  storageColRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  storageLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.muted,
  },
  storageValue: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.base,
    color: colors.ink,
  },
  storageValueSuccess: {
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.base,
    color: colors.success,
  },
  storageSub: {
    fontSize: 11,
    color: colors.subtle,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingTop: spacing.xs,
  },
  switchTextWrap: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.ink,
  },
  switchDesc: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
    lineHeight: 17,
  },
  limitSection: {
    gap: spacing.sm,
  },
  limitRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  limitChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.elevated,
  },
  limitChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  limitChipText: {
    fontSize: typography.sizes.xs,
    fontWeight: '600',
    color: colors.muted,
  },
  limitChipTextActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  cacheFeedback: {
    fontSize: typography.sizes.xs,
    color: colors.accent,
  },
  storageHint: {
    fontSize: 11,
    color: colors.subtle,
    lineHeight: 16,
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
