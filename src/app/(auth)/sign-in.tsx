import React, { useRef, useState } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import {
  AlertCircle,
  BookHeadphones,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Sparkles,
  User,
} from 'lucide-react-native'
import { AppButton, AppInput, type AppInputRef } from '@/shared/components'
import { colors, radii, shadows, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { useAuthStore } from '@/features/auth/store'

type AuthMode = 'sign-in' | 'sign-up'

interface FieldErrors {
  name?: string | null
  email?: string | null
  password?: string | null
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function SignInScreen() {
  const signIn = useAuthStore((state) => state.signIn)
  const signUp = useAuthStore((state) => state.signUp)
  const enterDemoMode = useAuthStore((state) => state.enterDemoMode)

  const [mode, setMode] = useState<AuthMode>('sign-in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [enteringDemo, setEnteringDemo] = useState(false)

  const emailInputRef = useRef<AppInputRef>(null)
  const passwordInputRef = useRef<AppInputRef>(null)

  const handleModeChange = (nextMode: AuthMode) => {
    if (nextMode === mode || pending || enteringDemo) return
    void Haptics.selectionAsync().catch(() => {})
    setMode(nextMode)
    setFieldErrors({})
    setFormError(null)
  }

  const validate = (): boolean => {
    const errors: FieldErrors = {}
    const trimmedName = name.trim()
    const trimmedEmail = email.trim()

    if (mode === 'sign-up' && trimmedName.length < 2) {
      errors.name = 'Informe seu nome completo (mínimo 2 caracteres).'
    }

    if (!trimmedEmail) {
      errors.email = 'Informe seu e-mail.'
    } else if (!EMAIL_REGEX.test(trimmedEmail)) {
      errors.email = 'Digite um endereço de e-mail válido.'
    }

    if (!password) {
      errors.password = 'Informe sua senha.'
    } else if (password.length < 8) {
      errors.password = 'A senha deve ter no mínimo 8 caracteres.'
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleSubmit = async () => {
    if (pending || enteringDemo) return
    setFormError(null)

    if (!validate()) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
      return
    }

    setPending(true)
    try {
      if (mode === 'sign-in') {
        await signIn(email.trim(), password)
      } else {
        await signUp(name.trim(), email.trim(), password)
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (error) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {})
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : 'Não foi possível concluir. Verifique seus dados e tente novamente.'
      setFormError(message)
    } finally {
      setPending(false)
    }
  }

  const handleDemoMode = async () => {
    if (pending || enteringDemo) return
    setFormError(null)
    setEnteringDemo(true)
    try {
      await enterDemoMode()
    } finally {
      setEnteringDemo(false)
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.keyboardAvoiding}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <View style={styles.brandBadge}>
              <BookHeadphones size={26} color={colors.accent} strokeWidth={2} />
            </View>
            <Text style={styles.eyebrow}>AUDITECA • AUDIOLIVROS SINCRONIZADOS</Text>
            <Text style={styles.title} accessibilityRole="header">
              {mode === 'sign-in' ? 'Entrar na sua biblioteca' : 'Criar sua conta'}
            </Text>
            <Text style={styles.subtitle}>
              Seu progresso, marcadores e anotações ficam sincronizados por livro em todos os seus
              acessos.
            </Text>
          </View>

          <View style={styles.card}>
            <View
              style={styles.modeSwitchContainer}
              accessibilityRole="tablist"
              accessibilityLabel="Modo de autenticação"
            >
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === 'sign-in' }}
                accessibilityLabel="Entrar na sua biblioteca"
                onPress={() => handleModeChange('sign-in')}
                style={[styles.modeTab, mode === 'sign-in' && styles.modeTabActive]}
              >
                <Text
                  style={[styles.modeTabText, mode === 'sign-in' && styles.modeTabTextActive]}
                >
                  Entrar
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === 'sign-up' }}
                accessibilityLabel="Criar sua conta"
                onPress={() => handleModeChange('sign-up')}
                style={[styles.modeTab, mode === 'sign-up' && styles.modeTabActive]}
              >
                <Text
                  style={[styles.modeTabText, mode === 'sign-up' && styles.modeTabTextActive]}
                >
                  Criar conta
                </Text>
              </Pressable>
            </View>

            <View style={styles.formFields}>
              {mode === 'sign-up' ? (
                <AppInput
                  label="Nome"
                  placeholder="Digite seu nome"
                  value={name}
                  onChangeText={(text) => {
                    setName(text)
                    if (fieldErrors.name) {
                      setFieldErrors((prev) => ({ ...prev, name: null }))
                    }
                    if (formError) setFormError(null)
                  }}
                  error={fieldErrors.name}
                  autoCapitalize="words"
                  autoCorrect={false}
                  autoComplete="name"
                  textContentType="name"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  editable={!pending && !enteringDemo}
                  onSubmitEditing={() => emailInputRef.current?.focus()}
                  accessibilityLabel="Nome completo"
                  leftIcon={<User size={18} color={colors.muted} />}
                />
              ) : null}

              <AppInput
                ref={emailInputRef}
                label="E-mail"
                placeholder="voce@exemplo.com"
                value={email}
                onChangeText={(text) => {
                  setEmail(text)
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: null }))
                  }
                  if (formError) setFormError(null)
                }}
                error={fieldErrors.email}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                blurOnSubmit={false}
                editable={!pending && !enteringDemo}
                onSubmitEditing={() => passwordInputRef.current?.focus()}
                accessibilityLabel="Endereço de e-mail"
                leftIcon={<Mail size={18} color={colors.muted} />}
              />

              <AppInput
                ref={passwordInputRef}
                label="Senha"
                placeholder="Mínimo de 8 caracteres"
                value={password}
                onChangeText={(text) => {
                  setPassword(text)
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({ ...prev, password: null }))
                  }
                  if (formError) setFormError(null)
                }}
                error={fieldErrors.password}
                helperText={
                  mode === 'sign-up' && !fieldErrors.password
                    ? 'Use pelo menos 8 caracteres para proteger sua biblioteca.'
                    : undefined
                }
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                textContentType={mode === 'sign-in' ? 'password' : 'newPassword'}
                returnKeyType="done"
                editable={!pending && !enteringDemo}
                onSubmitEditing={() => void handleSubmit()}
                accessibilityLabel="Senha"
                leftIcon={<Lock size={18} color={colors.muted} />}
                rightAccessory={
                  <Pressable
                    onPress={() => setShowPassword((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={styles.passwordToggle}
                  >
                    {showPassword ? (
                      <EyeOff size={20} color={colors.muted} />
                    ) : (
                      <Eye size={20} color={colors.muted} />
                    )}
                  </Pressable>
                }
              />
            </View>

            {formError ? (
              <View style={styles.errorBanner} accessibilityRole="alert">
                <AlertCircle size={18} color={colors.danger} style={styles.errorIcon} />
                <Text style={styles.errorBannerText}>{formError}</Text>
              </View>
            ) : null}

            <AppButton
              title={
                pending
                  ? 'Aguarde…'
                  : mode === 'sign-in'
                    ? 'Entrar na biblioteca'
                    : 'Criar minha conta'
              }
              variant="primary"
              size="lg"
              fullWidth
              loading={pending}
              disabled={enteringDemo}
              onPress={() => void handleSubmit()}
              style={styles.submitButton}
            />

            <Pressable
              onPress={() => handleModeChange(mode === 'sign-in' ? 'sign-up' : 'sign-in')}
              disabled={pending || enteringDemo}
              accessibilityRole="button"
              accessibilityLabel={
                mode === 'sign-in'
                  ? 'Ainda não tenho uma conta. Ir para cadastro'
                  : 'Já tenho uma conta. Ir para login'
              }
              style={styles.switchLinkButton}
            >
              <Text style={styles.switchLinkText}>
                {mode === 'sign-in' ? 'Ainda não tenho uma conta? ' : 'Já possui uma conta? '}
                <Text style={styles.switchLinkAccent}>
                  {mode === 'sign-in' ? 'Cadastre-se' : 'Entrar'}
                </Text>
              </Text>
            </Pressable>
          </View>

          <View style={styles.demoSection}>
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>ou</Text>
              <View style={styles.dividerLine} />
            </View>

            <AppButton
              title="Modo demonstração offline"
              variant="ghost"
              size="md"
              fullWidth
              loading={enteringDemo}
              disabled={pending}
              onPress={() => void handleDemoMode()}
              leftIcon={<Sparkles size={16} color={colors.accent} />}
              accessibilityLabel="Entrar no modo demonstração offline"
            />
            <Text style={styles.demoHint}>
              Explore a estante e o leitor sincronizado sem conexão com o servidor.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardAvoiding: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  headerBlock: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  brandBadge: {
    width: 56,
    height: 56,
    borderRadius: radii.lg,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.accentGlow,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.base,
  },
  eyebrow: {
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    letterSpacing: 1.6,
    color: colors.accent,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  title: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.xxl,
    color: colors.ink,
    textAlign: 'center',
    lineHeight: 36,
  },
  subtitle: {
    marginTop: spacing.sm,
    fontSize: typography.sizes.sm,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 340,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    ...shadows.card,
  },
  modeSwitchContainer: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderRadius: radii.md,
    padding: spacing.xs,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  modeTab: {
    flex: 1,
    minHeight: touchTargets.buttonHeight,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTabActive: {
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeTabText: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.muted,
  },
  modeTabTextActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  formFields: {
    gap: spacing.base,
  },
  passwordToggle: {
    minWidth: touchTargets.buttonHeight,
    minHeight: touchTargets.buttonHeight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -spacing.sm,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.dangerMuted,
    borderWidth: 1,
    borderColor: 'rgba(248, 81, 73, 0.35)',
    borderRadius: radii.md,
    padding: spacing.md,
    marginTop: spacing.base,
    gap: spacing.sm,
  },
  errorIcon: {
    marginTop: 1,
  },
  errorBannerText: {
    flex: 1,
    fontSize: typography.sizes.sm,
    color: colors.ink,
    lineHeight: 19,
  },
  submitButton: {
    marginTop: spacing.lg,
  },
  switchLinkButton: {
    minHeight: touchTargets.buttonHeight,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  switchLinkText: {
    fontSize: typography.sizes.sm,
    color: colors.muted,
  },
  switchLinkAccent: {
    color: colors.accent,
    fontWeight: '600',
  },
  demoSection: {
    marginTop: spacing.lg,
    alignItems: 'center',
    gap: spacing.md,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: spacing.md,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.borderStrong,
  },
  dividerText: {
    fontSize: typography.sizes.xs,
    color: colors.subtle,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  demoHint: {
    fontSize: typography.sizes.xs,
    color: colors.subtle,
    textAlign: 'center',
    lineHeight: 17,
    maxWidth: 300,
  },
})
