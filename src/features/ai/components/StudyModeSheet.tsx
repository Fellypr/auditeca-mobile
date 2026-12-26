import React from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as Haptics from 'expo-haptics'
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  RotateCw,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react-native'
import { BottomSheetModal, ProgressBar } from '@/shared/components'
import {
  colors,
  radii,
  spacing,
  touchTargets,
  typography,
} from '@/shared/theme/tokens'
import type {
  StudyQuestionCount,
  StudyQuizData,
  StudyQuizStatus,
} from '../types'

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const
const QUESTION_COUNTS: StudyQuestionCount[] = [3, 4, 5]

export interface StudyModeSheetProps {
  visible: boolean
  onClose: () => void
  chapterLabel: string
  availableChapters?: readonly { id: string; title: string }[]
  selectedChapterId?: string | null
  onSelectChapter?: (chapterId: string | null) => void
  status: StudyQuizStatus
  questionCount: StudyQuestionCount
  onSelectQuestionCount: (count: StudyQuestionCount) => void
  quiz: StudyQuizData | null
  currentIndex: number
  answers: Record<number, number>
  score: number
  error: string | null
  onGenerate: (options?: { skipCache?: boolean }) => void
  onSelectAnswer: (optionIndex: number) => void
  onNextQuestion: () => void
  onReset: () => void
}

export function StudyModeSheet({
  visible,
  onClose,
  chapterLabel,
  availableChapters = [],
  selectedChapterId = null,
  onSelectChapter,
  status,
  questionCount,
  onSelectQuestionCount,
  quiz,
  currentIndex,
  answers,
  score,
  error,
  onGenerate,
  onSelectAnswer,
  onNextQuestion,
  onReset,
}: StudyModeSheetProps) {
  const currentQuestion =
    status === 'quiz' && quiz ? quiz.questions[currentIndex] ?? null : null
  const selectedOption =
    currentQuestion !== null ? answers[currentIndex] : undefined
  const isAnswered = selectedOption !== undefined

  const totalQuestions = quiz?.questions.length ?? questionCount
  const progressPercent =
    status === 'quiz' && totalQuestions > 0
      ? ((currentIndex + (isAnswered ? 1 : 0)) / totalQuestions) * 100
      : 0

  const handlePickOption = (optionIndex: number) => {
    if (!currentQuestion || isAnswered) return
    if (optionIndex === currentQuestion.correctIndex) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {})
    }
    onSelectAnswer(optionIndex)
  }

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      title="Modo Estudo"
      subtitle={chapterLabel}
      maxHeight="88%"
    >
      {/* IDLE / LOADING / ERROR */}
      {status === 'idle' || status === 'loading' || status === 'error' ? (
        <View style={styles.welcomeContainer}>
          <View style={styles.heroIconWrap}>
            <GraduationCap size={32} color={colors.accent} />
          </View>

          <Text style={styles.heroTitle}>Vamos revisar o capítulo?</Text>
          <Text style={styles.heroSubtitle}>
            O Tutor de IA cria perguntas personalizadas apenas sobre o trecho que você já
            ouviu ou leu — sem spoilers.
          </Text>

          {/* Chapter focus selector (only already-read chapters — anti-spoiler) */}
          {availableChapters.length > 0 && onSelectChapter ? (
            <View style={styles.countSection}>
              <Text style={styles.sectionLabel}>Foco da revisão</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chapterChipRow}
              >
                <Pressable
                  disabled={status === 'loading'}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {})
                    onSelectChapter(null)
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedChapterId === null }}
                  style={({ pressed }) => [
                    styles.chapterChip,
                    selectedChapterId === null && styles.countPillActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.chapterChipText,
                      selectedChapterId === null && styles.countPillTextActive,
                    ]}
                  >
                    Trecho atual
                  </Text>
                </Pressable>

                {availableChapters.map((ch) => {
                  const active = selectedChapterId === ch.id
                  return (
                    <Pressable
                      key={ch.id}
                      disabled={status === 'loading'}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {})
                        onSelectChapter(ch.id)
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={({ pressed }) => [
                        styles.chapterChip,
                        active && styles.countPillActive,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.chapterChipText,
                          active && styles.countPillTextActive,
                        ]}
                      >
                        {ch.title}
                      </Text>
                    </Pressable>
                  )
                })}
              </ScrollView>
            </View>
          ) : null}

          {/* Question count selector */}
          <View style={styles.countSection}>
            <Text style={styles.sectionLabel}>Quantidade de perguntas</Text>
            <View style={styles.countRow}>
              {QUESTION_COUNTS.map((count) => {
                const active = questionCount === count
                return (
                  <Pressable
                    key={count}
                    disabled={status === 'loading'}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {})
                      onSelectQuestionCount(count)
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${count} perguntas`}
                    style={({ pressed }) => [
                      styles.countPill,
                      active && styles.countPillActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.countPillText,
                        active && styles.countPillTextActive,
                        typography.tabularNums,
                      ]}
                    >
                      {count} perguntas
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>

          {/* Error banner */}
          {status === 'error' && error ? (
            <View style={styles.errorBanner}>
              <AlertCircle size={18} color={colors.danger} />
              <Text style={styles.errorBannerText}>{error}</Text>
            </View>
          ) : null}

          {/* Primary generate button */}
          <Pressable
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
              onGenerate()
            }}
            disabled={status === 'loading'}
            accessibilityRole="button"
            accessibilityLabel="Gerar as perguntas de revisão"
            style={({ pressed }) => [
              styles.primaryBtn,
              status === 'loading' && styles.primaryBtnDisabled,
              pressed && styles.pressed,
            ]}
          >
            {status === 'loading' ? (
              <>
                <ActivityIndicator size="small" color={colors.accentForeground} />
                <Text style={styles.primaryBtnText}>Preparando perguntas...</Text>
              </>
            ) : (
              <>
                <Sparkles size={18} color={colors.accentForeground} />
                <Text style={styles.primaryBtnText}>Gerar as Perguntas</Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* QUIZ ACTIVE */}
      {status === 'quiz' && quiz && currentQuestion ? (
        <View style={styles.quizContainer}>
          <View style={styles.quizMetaRow}>
            <Text style={[styles.quizCounter, typography.tabularNums]}>
              Pergunta {currentIndex + 1} de {quiz.questions.length}
            </Text>
            {quiz.topic ? (
              <Text style={styles.quizTopic} numberOfLines={1}>
                {quiz.topic}
              </Text>
            ) : null}
          </View>

          <ProgressBar
            progress={progressPercent}
            height={6}
            accessibilityLabel="Progresso do quiz"
          />

          <Text style={styles.questionText}>{currentQuestion.question}</Text>

          <View style={styles.optionsList}>
            {currentQuestion.options.map((optionText, idx) => {
              const isSelected = selectedOption === idx
              const isCorrect = idx === currentQuestion.correctIndex
              const showCorrect = isAnswered && isCorrect
              const showWrong = isAnswered && isSelected && !isCorrect

              return (
                <Pressable
                  key={OPTION_LETTERS[idx]}
                  onPress={() => handlePickOption(idx)}
                  disabled={isAnswered}
                  accessibilityRole="button"
                  accessibilityLabel={`Alternativa ${OPTION_LETTERS[idx]}: ${optionText}`}
                  style={({ pressed }) => [
                    styles.optionCard,
                    showCorrect && styles.optionCardCorrect,
                    showWrong && styles.optionCardWrong,
                    isAnswered && !showCorrect && !showWrong && styles.optionCardMuted,
                    pressed && !isAnswered && styles.pressed,
                  ]}
                >
                  <View
                    style={[
                      styles.optionLetterBadge,
                      showCorrect && styles.optionLetterCorrect,
                      showWrong && styles.optionLetterWrong,
                    ]}
                  >
                    <Text
                      style={[
                        styles.optionLetterText,
                        (showCorrect || showWrong) && styles.optionLetterTextHighlight,
                      ]}
                    >
                      {OPTION_LETTERS[idx]}
                    </Text>
                  </View>

                  <Text style={styles.optionText}>{optionText}</Text>

                  {showCorrect ? (
                    <CheckCircle2 size={18} color={colors.success} />
                  ) : showWrong ? (
                    <XCircle size={18} color={colors.danger} />
                  ) : null}
                </Pressable>
              )
            })}
          </View>

          {/* Immediate Tutor Explanation after answering */}
          {isAnswered ? (
            <View style={styles.feedbackCard}>
              <View style={styles.feedbackHeader}>
                <Sparkles size={15} color={colors.accent} />
                <Text style={styles.feedbackTitle}>Explicação do Tutor</Text>
              </View>
              <Text style={styles.feedbackText}>{currentQuestion.explanation}</Text>
            </View>
          ) : null}

          {isAnswered ? (
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                onNextQuestion()
              }}
              accessibilityRole="button"
              accessibilityLabel={
                currentIndex + 1 < quiz.questions.length
                  ? 'Ir para a próxima pergunta'
                  : 'Ver resultado do quiz'
              }
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.primaryBtnText}>
                {currentIndex + 1 < quiz.questions.length
                  ? 'Próxima Pergunta'
                  : 'Ver Resultado'}
              </Text>
              <ArrowRight size={18} color={colors.accentForeground} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* SUMMARY */}
      {status === 'summary' && quiz ? (
        <View style={styles.summaryContainer}>
          <View style={styles.scoreCard}>
            <View style={styles.trophyWrap}>
              <Trophy size={28} color={colors.accent} />
            </View>
            <Text style={[styles.scoreValue, typography.tabularNums]}>
              {score} / {quiz.questions.length}
            </Text>
            <Text style={styles.scoreLabel}>
              {score === quiz.questions.length
                ? 'Excelente! Você dominou este trecho.'
                : score >= Math.ceil(quiz.questions.length / 2)
                  ? 'Muito bem! Boa retenção do conteúdo.'
                  : 'Boa revisão! Vale reler os pontos abaixo.'}
            </Text>
          </View>

          <View style={styles.reviewList}>
            {quiz.questions.map((q, idx) => {
              const userChoice = answers[idx]
              const isCorrect = userChoice === q.correctIndex
              return (
                <View key={q.id} style={styles.reviewItem}>
                  <View style={styles.reviewItemHeader}>
                    {isCorrect ? (
                      <CheckCircle2 size={16} color={colors.success} />
                    ) : (
                      <XCircle size={16} color={colors.danger} />
                    )}
                    <Text style={styles.reviewQuestion}>
                      {idx + 1}. {q.question}
                    </Text>
                  </View>

                  <Text style={styles.reviewAnswer}>
                    Gabarito: {OPTION_LETTERS[q.correctIndex]} — {q.options[q.correctIndex]}
                  </Text>
                  <Text style={styles.reviewExplanation}>{q.explanation}</Text>
                </View>
              )
            })}
          </View>

          <View style={styles.summaryActions}>
            <Pressable
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
                onGenerate({ skipCache: true })
              }}
              accessibilityRole="button"
              accessibilityLabel="Gerar novas perguntas"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
            >
              <RotateCw size={17} color={colors.accentForeground} />
              <Text style={styles.primaryBtnText}>Gerar Novas Perguntas</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                onReset()
                onClose()
              }}
              accessibilityRole="button"
              accessibilityLabel="Voltar à leitura"
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            >
              <BookOpen size={17} color={colors.ink} />
              <Text style={styles.secondaryBtnText}>Voltar à Leitura</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </BottomSheetModal>
  )
}

const styles = StyleSheet.create({
  welcomeContainer: {
    alignItems: 'center',
    gap: spacing.base,
    paddingBottom: spacing.sm,
  },
  heroIconWrap: {
    width: 64,
    height: 64,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  heroTitle: {
    color: colors.ink,
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.xl,
    textAlign: 'center',
  },
  heroSubtitle: {
    color: colors.muted,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: spacing.sm,
  },
  countSection: {
    width: '100%',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  countRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  countPill: {
    flex: 1,
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  countPillActive: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  countPillText: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  countPillTextActive: {
    color: colors.accent,
  },
  chapterChipRow: {
    gap: spacing.xs,
    paddingVertical: 2,
  },
  chapterChip: {
    maxWidth: 210,
    minHeight: 36,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  chapterChipText: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  errorBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.dangerMuted,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(248, 81, 73, 0.35)',
    padding: spacing.md,
  },
  errorBannerText: {
    flex: 1,
    color: colors.ink,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
  },
  primaryBtn: {
    width: '100%',
    minHeight: touchTargets.buttonHeight,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  primaryBtnDisabled: {
    opacity: 0.8,
  },
  primaryBtnText: {
    color: colors.accentForeground,
    fontSize: typography.sizes.md,
    fontWeight: '700',
  },
  secondaryBtn: {
    width: '100%',
    minHeight: touchTargets.buttonHeight,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  secondaryBtnText: {
    color: colors.ink,
    fontSize: typography.sizes.md,
    fontWeight: '700',
  },
  quizContainer: {
    gap: spacing.md,
    paddingBottom: spacing.sm,
  },
  quizMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  quizCounter: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  quizTopic: {
    flexShrink: 1,
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '600',
  },
  questionText: {
    color: colors.ink,
    fontFamily: typography.fontBrandSemiBold,
    fontSize: typography.sizes.base,
    lineHeight: 24,
    marginTop: spacing.xs,
  },
  optionsList: {
    gap: spacing.sm,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: touchTargets.buttonHeight,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  optionCardCorrect: {
    backgroundColor: 'rgba(63, 185, 80, 0.16)',
    borderColor: colors.success,
  },
  optionCardWrong: {
    backgroundColor: colors.dangerMuted,
    borderColor: colors.danger,
  },
  optionCardMuted: {
    opacity: 0.62,
  },
  optionLetterBadge: {
    width: 28,
    height: 28,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionLetterCorrect: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  optionLetterWrong: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  optionLetterText: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  optionLetterTextHighlight: {
    color: colors.accentForeground,
  },
  optionText: {
    flex: 1,
    color: colors.ink,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
  },
  feedbackCard: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs + 2,
  },
  feedbackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  feedbackTitle: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  feedbackText: {
    color: colors.ink,
    fontSize: typography.sizes.sm,
    lineHeight: 20,
  },
  summaryContainer: {
    gap: spacing.base,
    paddingBottom: spacing.sm,
  },
  scoreCard: {
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.xs + 2,
  },
  trophyWrap: {
    width: 52,
    height: 52,
    borderRadius: radii.full,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxs,
  },
  scoreValue: {
    color: colors.ink,
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.xxl,
  },
  scoreLabel: {
    color: colors.muted,
    fontSize: typography.sizes.sm,
    textAlign: 'center',
  },
  reviewList: {
    gap: spacing.sm,
  },
  reviewItem: {
    backgroundColor: colors.elevated,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    gap: spacing.xs,
  },
  reviewItemHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  reviewQuestion: {
    flex: 1,
    color: colors.ink,
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    lineHeight: 20,
  },
  reviewAnswer: {
    color: colors.accent,
    fontSize: typography.sizes.xs,
    fontWeight: '700',
  },
  reviewExplanation: {
    color: colors.muted,
    fontSize: typography.sizes.xs,
    lineHeight: 18,
  },
  summaryActions: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  pressed: {
    opacity: 0.72,
  },
})
