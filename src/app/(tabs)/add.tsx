import React, { useEffect, useRef, useState } from 'react'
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
import { useRouter } from 'expo-router'
import * as DocumentPicker from 'expo-document-picker'
import * as Haptics from 'expo-haptics'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  FileAudio2,
  FileJson2,
  FileText,
  Gauge,
  Image as ImageIcon,
  Mic,
  Play,
  Sparkles,
  Terminal,
  Type,
  Upload,
  X,
} from 'lucide-react-native'
import { AppButton, AppInput, ProgressBar } from '@/shared/components'
import { colors, radii, spacing, touchTargets, typography } from '@/shared/theme/tokens'
import { useAuthStore } from '@/features/auth/store'
import {
  BookConflictError,
  DEFAULT_VPS_URL,
  SPEED_OPTIONS,
  VOZES_DISPONIVEIS,
  cleanFileNameToTitle,
  fetchVpsJobStatus,
  registerBookInBackend,
  saveTrackedTask,
  startAiGenerationJob,
  syncBookJob,
  updateTrackedTask,
  uploadFileToVpsBiblioteca,
  uploadManualBook,
  type PickedFile,
  type VpsLogEntry,
} from '@/features/upload'
import type { BookRecord } from '@/types'

type UploadMode = 'ai' | 'manual'

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function AddBookScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id) ?? 'mobile'

  const [mode, setMode] = useState<UploadMode>('ai')

  // AI Mode state
  const [docFile, setDocFile] = useState<PickedFile | null>(null)
  const [selectedVoice, setSelectedVoice] = useState(VOZES_DISPONIVEIS[0].id)
  const [selectedRate, setSelectedRate] = useState('+0%')
  const [paginaInicial, setPaginaInicial] = useState('')
  const [paginaFinal, setPaginaFinal] = useState('')
  const [headerFilter, setHeaderFilter] = useState('')

  // Manual Mode state
  const [audioFile, setAudioFile] = useState<PickedFile | null>(null)
  const [jsonFile, setJsonFile] = useState<PickedFile | null>(null)
  const [manualPdfFile, setManualPdfFile] = useState<PickedFile | null>(null)

  // Shared fields
  const [title, setTitle] = useState('')
  const [isTitleCustomized, setIsTitleCustomized] = useState(false)
  const [coverUrl, setCoverUrl] = useState('')

  // Execution state
  const [busy, setBusy] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [progressPercent, setProgressPercent] = useState(0)
  const [partsInfo, setPartsInfo] = useState<{ current: number; total: number } | null>(null)
  const [logs, setLogs] = useState<VpsLogEntry[]>([])
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [conflictBook, setConflictBook] = useState<{ id: string; name: string } | null>(null)
  const [createdBook, setCreatedBook] = useState<BookRecord | null>(null)

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const seenLogsRef = useRef<Set<string>>(new Set())

  const clearPolling = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      clearPolling()
      abortRef.current?.abort()
    }
  }, [])

  const appendLog = (mensagem: string, nivel: VpsLogEntry['nivel'] = 'INFO') => {
    const tempo = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    setLogs((prev) => [
      ...prev.slice(-40),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        tempo,
        nivel,
        mensagem,
      },
    ])
  }

  const pickFile = async (
    types: string[],
    onPicked: (file: PickedFile) => void
  ) => {
    try {
      void Haptics.selectionAsync().catch(() => {})
      const result = await DocumentPicker.getDocumentAsync({
        type: types,
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (result.canceled || !result.assets?.[0]) return
      const asset = result.assets[0]
      onPicked({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
        size: asset.size,
        file: asset.file ?? null,
      })
      setErrorMessage(null)
      setConflictBook(null)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível selecionar o arquivo.'
      setErrorMessage(msg)
    }
  }

  const handlePickDocument = () => {
    void pickFile(
      [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
      (file) => {
        setDocFile(file)
        if (!title.trim() || !isTitleCustomized) {
          setTitle(cleanFileNameToTitle(file.name))
        }
      }
    )
  }

  const handlePickAudio = () => {
    void pickFile(['audio/*'], (file) => {
      setAudioFile(file)
      if ((!title.trim() || !isTitleCustomized) && !jsonFile) {
        setTitle(cleanFileNameToTitle(file.name))
      }
    })
  }

  const handlePickJson = () => {
    void pickFile(['application/json', 'text/plain'], (file) => {
      setJsonFile(file)
      if (!title.trim() || !isTitleCustomized) {
        setTitle(cleanFileNameToTitle(file.name))
      }
    })
  }

  const handlePickManualPdf = () => {
    void pickFile(['application/pdf'], (file) => {
      setManualPdfFile(file)
    })
  }

  const handleCancelJob = () => {
    clearPolling()
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
    setStatusMessage('Acompanhamento pausado. A VPS continua processando em segundo plano.')
    appendLog('Acompanhamento local cancelado pelo usuário.', 'WARN')
  }

  const startLiveJobPolling = (book: BookRecord, jobId: string) => {
    clearPolling()
    seenLogsRef.current.clear()

    pollTimerRef.current = setInterval(() => {
      void (async () => {
        try {
          const status = await fetchVpsJobStatus(jobId, DEFAULT_VPS_URL)

          if (Array.isArray(status.logs_recentes)) {
            for (const entry of status.logs_recentes) {
              const sig = `${entry.tempo || ''}|${entry.mensagem || ''}`
              if (entry.mensagem && !seenLogsRef.current.has(sig)) {
                seenLogsRef.current.add(sig)
                appendLog(entry.mensagem, entry.nivel || 'INFO')
              }
            }
          }

          const comp = Number(status.partes_concluidas) || 0
          const total = Number(status.total_partes) || book.totalParts || 0
          if (total > 0) {
            setPartsInfo({ current: comp, total })
          }

          const pct =
            typeof status.progresso === 'number' && status.progresso > 0
              ? Math.min(99, Math.round(status.progresso))
              : total > 0
                ? Math.min(95, Math.round((comp / total) * 100))
                : progressPercent

          setProgressPercent(pct)
          if (status.mensagem) {
            setStatusMessage(status.mensagem)
          }

          await updateTrackedTask(book.id, {
            completedParts: comp,
            totalParts: total,
            status: status.status === 'concluido' ? 'concluido' : 'processando',
          })

          void syncBookJob(book.id, jobId, DEFAULT_VPS_URL).catch(() => {})

          if (status.status === 'concluido' || status.status === 'sucesso') {
            clearPolling()
            setProgressPercent(100)
            setBusy(false)
            setStatusMessage('Audiolivro concluído e pronto para ouvir!')
            appendLog('Síntese concluída com sucesso!', 'SUCCESS')
            await updateTrackedTask(book.id, {
              status: 'concluido',
              completedParts: total,
              totalParts: total,
            })
            void queryClient.invalidateQueries({ queryKey: ['tasks-books'] })
            void queryClient.invalidateQueries({ queryKey: ['library'] })
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
          } else if (status.status === 'erro') {
            clearPolling()
            setBusy(false)
            const msg = status.mensagem || 'Erro no processamento do audiolivro.'
            setErrorMessage(msg)
            appendLog(msg, 'ERROR')
          }
        } catch {
          // Transient polling network error; keep trying on next tick
        }
      })()
    }, 3000)
  }

  const submitAiMode = async (replaceExisting = false) => {
    if (!docFile) {
      setErrorMessage('Selecione um arquivo PDF ou DOCX para gerar o audiolivro.')
      return
    }
    const finalTitle = title.trim() || cleanFileNameToTitle(docFile.name)
    if (!finalTitle) {
      setErrorMessage('Informe o título do livro.')
      return
    }

    const parsedStart = paginaInicial.trim() ? Number.parseInt(paginaInicial.trim(), 10) : undefined
    const parsedEnd = paginaFinal.trim() ? Number.parseInt(paginaFinal.trim(), 10) : undefined
    if (
      (parsedStart !== undefined && (!Number.isInteger(parsedStart) || parsedStart < 1)) ||
      (parsedEnd !== undefined && (!Number.isInteger(parsedEnd) || parsedEnd < 1))
    ) {
      setErrorMessage('Informe números de página válidos (maiores que 0).')
      return
    }
    if (parsedStart && parsedEnd && parsedEnd < parsedStart) {
      setErrorMessage('A página final deve ser maior ou igual à página inicial.')
      return
    }

    setBusy(true)
    setErrorMessage(null)
    setConflictBook(null)
    setCreatedBook(null)
    setLogs([])
    setProgressPercent(5)
    setPartsInfo(null)
    setStatusMessage('Enviando documento para o motor Edge-TTS...')
    appendLog(`Enviando "${docFile.name}" para ${DEFAULT_VPS_URL}...`, 'INFO')

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const job = await startAiGenerationJob({
        file: docFile,
        voz: selectedVoice,
        rate: selectedRate,
        termoCabecalho: headerFilter.trim() || undefined,
        paginaInicial: parsedStart,
        paginaFinal: parsedEnd,
        vpsUrl: DEFAULT_VPS_URL,
        signal: controller.signal,
      })

      setProgressPercent(12)
      appendLog(`Job criado na VPS: ${job.jobId}`, 'SUCCESS')
      setStatusMessage('Salvando PDF original e registrando na biblioteca...')

      let pdfUrl: string | null = null
      if (docFile.name.toLowerCase().endsWith('.pdf')) {
        try {
          const sanitized = finalTitle.replace(/[^a-z0-9_-]+/gi, '_')
          pdfUrl = await uploadFileToVpsBiblioteca(
            docFile,
            `${sanitized}.pdf`,
            userId,
            DEFAULT_VPS_URL,
            controller.signal
          )
          appendLog('PDF original salvo para modo Folha Real.', 'INFO')
        } catch {
          appendLog('Aviso: não foi possível anexar o PDF original; seguindo com áudio + texto.', 'WARN')
        }
      }

      let savedBook: BookRecord
      try {
        savedBook = await registerBookInBackend({
          name: finalTitle,
          audioUrl: job.audioUrl,
          jsonUrl: job.mapaUrl,
          pdfUrl,
          coverUrl: coverUrl.trim() || null,
          replaceExisting,
          status: 'processando',
          jobId: job.jobId,
          completedParts: 0,
          totalParts: job.totalPartes,
        })
      } catch (regErr) {
        if (regErr instanceof BookConflictError) {
          setConflictBook(regErr.existingBook)
          setBusy(false)
          setStatusMessage('')
          return
        }
        // Fallback local record if backend is unreachable (demo/offline)
        const nowIso = new Date().toISOString()
        savedBook = {
          id: `vps-${job.jobId}`,
          userId: 'local',
          name: finalTitle,
          audioUrl: job.audioUrl,
          jsonUrl: job.mapaUrl,
          pdfUrl,
          coverUrl: coverUrl.trim() || null,
          accentColor: null,
          durationSeconds: null,
          status: 'processando',
          jobId: job.jobId,
          completedParts: 0,
          totalParts: job.totalPartes,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
        appendLog('Livro registrado localmente para acompanhamento.', 'WARN')
      }

      setCreatedBook(savedBook)
      await saveTrackedTask(savedBook)
      void queryClient.invalidateQueries({ queryKey: ['tasks-books'] })
      void queryClient.invalidateQueries({ queryKey: ['library'] })

      setStatusMessage('Sintetizando voz neural na nuvem...')
      appendLog('Monitorando progresso em tempo real...', 'INFO')
      startLiveJobPolling(savedBook, job.jobId)
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar geração com IA.'
      setErrorMessage(msg)
      appendLog(msg, 'ERROR')
      setBusy(false)
    }
  }

  const submitManualMode = async (replaceExisting = false) => {
    if (!audioFile) {
      setErrorMessage('Selecione o arquivo de áudio (MP3, WAV, M4A, etc.).')
      return
    }
    if (!jsonFile) {
      setErrorMessage('Selecione o arquivo JSON de mapa de palavras.')
      return
    }
    const finalTitle = title.trim() || cleanFileNameToTitle(jsonFile.name)
    if (!finalTitle) {
      setErrorMessage('Informe o título do livro.')
      return
    }

    setBusy(true)
    setErrorMessage(null)
    setConflictBook(null)
    setCreatedBook(null)
    setProgressPercent(20)
    setStatusMessage('Preparando envio dos arquivos...')

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const savedBook = await uploadManualBook({
        audio: audioFile,
        wordMap: jsonFile,
        pdf: manualPdfFile,
        title: finalTitle,
        coverUrl: coverUrl.trim() || undefined,
        replaceExisting,
        userId,
        vpsUrl: DEFAULT_VPS_URL,
        signal: controller.signal,
        onStatus: (msg) => {
          setStatusMessage(msg)
          setProgressPercent((prev) => Math.min(90, prev + 20))
        },
      })

      setProgressPercent(100)
      setStatusMessage('Livro adicionado à sua biblioteca!')
      setCreatedBook(savedBook)
      await saveTrackedTask(savedBook)
      void queryClient.invalidateQueries({ queryKey: ['tasks-books'] })
      void queryClient.invalidateQueries({ queryKey: ['library'] })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      setBusy(false)
    } catch (err) {
      if (err instanceof BookConflictError) {
        setConflictBook(err.existingBook)
        setBusy(false)
        setStatusMessage('')
        return
      }
      if (err instanceof Error && err.name === 'AbortError') return
      const msg = err instanceof Error ? err.message : 'Erro ao enviar arquivos.'
      setErrorMessage(msg)
      setBusy(false)
    }
  }

  const handleSubmit = () => {
    if (busy) return
    if (mode === 'ai') {
      void submitAiMode(false)
    } else {
      void submitManualMode(false)
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.eyebrow}>ESTÚDIO AUDITECA</Text>
            <Text style={styles.title}>Adicionar livro</Text>
            <Text style={styles.subtitle}>
              Sintetize voz neural sincronizada via IA (Edge-TTS) ou envie seus próprios arquivos.
            </Text>
          </View>

          {/* Segmented Mode Control */}
          <View style={styles.segmentedControl}>
            <Pressable
              disabled={busy}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                setMode('ai')
                setErrorMessage(null)
                setConflictBook(null)
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === 'ai' }}
              style={[styles.segmentButton, mode === 'ai' && styles.segmentButtonActive]}
            >
              <Sparkles
                size={16}
                color={mode === 'ai' ? colors.accent : colors.muted}
              />
              <Text
                style={[styles.segmentText, mode === 'ai' && styles.segmentTextActive]}
              >
                Gerar com IA
              </Text>
            </Pressable>

            <Pressable
              disabled={busy}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                setMode('manual')
                setErrorMessage(null)
                setConflictBook(null)
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === 'manual' }}
              style={[styles.segmentButton, mode === 'manual' && styles.segmentButtonActive]}
            >
              <FileAudio2
                size={16}
                color={mode === 'manual' ? colors.accent : colors.muted}
              />
              <Text
                style={[styles.segmentText, mode === 'manual' && styles.segmentTextActive]}
              >
                Upload Manual
              </Text>
            </Pressable>
          </View>

          {mode === 'ai' ? (
            <View style={styles.formSection}>
              {/* PDF / DOCX Picker */}
              <Pressable
                disabled={busy}
                onPress={handlePickDocument}
                accessibilityRole="button"
                accessibilityLabel="Selecionar documento PDF ou DOCX"
                style={({ pressed }) => [
                  styles.pickerCard,
                  docFile && styles.pickerCardSelected,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.pickerIconWrap}>
                  <FileText size={22} color={colors.accent} />
                </View>
                <View style={styles.pickerTextWrap}>
                  <Text style={styles.pickerTitle}>
                    {docFile ? docFile.name : 'Documento (PDF ou DOCX)'}
                  </Text>
                  <Text style={styles.pickerSubtitle}>
                    {docFile
                      ? `${formatFileSize(docFile.size) || 'Arquivo pronto'} · Toque para trocar`
                      : 'Extração de texto e síntese neural com mapa de palavras'}
                  </Text>
                </View>
              </Pressable>

              {/* 5 Neural Voices */}
              <View style={styles.fieldBlock}>
                <View style={styles.fieldLabelRow}>
                  <Mic size={16} color={colors.accent} />
                  <Text style={styles.fieldLabel}>Voz do Narrador (Edge-TTS)</Text>
                </View>
                <View style={styles.voiceGrid}>
                  {VOZES_DISPONIVEIS.map((voice) => {
                    const selected = selectedVoice === voice.id
                    return (
                      <Pressable
                        key={voice.id}
                        disabled={busy}
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {})
                          setSelectedVoice(voice.id)
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        style={[
                          styles.voiceCard,
                          selected && styles.voiceCardSelected,
                        ]}
                      >
                        <View style={styles.voiceCardTop}>
                          <Text
                            style={[
                              styles.voiceName,
                              selected && styles.voiceNameSelected,
                            ]}
                          >
                            {voice.name}
                          </Text>
                          <View style={styles.localeBadge}>
                            <Text style={styles.localeText}>{voice.locale}</Text>
                          </View>
                        </View>
                        <Text style={styles.voiceDesc} numberOfLines={1}>
                          {voice.description}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              </View>

              {/* Speed Selector */}
              <View style={styles.fieldBlock}>
                <View style={styles.fieldLabelRow}>
                  <Gauge size={16} color={colors.accent} />
                  <Text style={styles.fieldLabel}>Velocidade da Narração</Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.speedRow}
                >
                  {SPEED_OPTIONS.map((opt) => {
                    const active = selectedRate === opt.value
                    return (
                      <Pressable
                        key={opt.value}
                        disabled={busy}
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {})
                          setSelectedRate(opt.value)
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        style={[
                          styles.speedPill,
                          active && styles.speedPillActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.speedPillText,
                            active && styles.speedPillTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    )
                  })}
                </ScrollView>
              </View>

              {/* Optional Page Range */}
              <View style={styles.rangeCard}>
                <Text style={styles.rangeTitle}>Intervalo de páginas (opcional)</Text>
                <Text style={styles.rangeSubtitle}>
                  Deixe vazio para sintetizar o documento inteiro.
                </Text>
                <View style={styles.rangeRow}>
                  <AppInput
                    label="Página inicial"
                    value={paginaInicial}
                    onChangeText={setPaginaInicial}
                    placeholder="Ex: 1"
                    keyboardType="number-pad"
                    editable={!busy}
                    containerStyle={styles.flex}
                  />
                  <AppInput
                    label="Página final"
                    value={paginaFinal}
                    onChangeText={setPaginaFinal}
                    placeholder="Ex: 50"
                    keyboardType="number-pad"
                    editable={!busy}
                    containerStyle={styles.flex}
                  />
                </View>
              </View>

              {/* Optional Header Filter */}
              <AppInput
                label="Filtro de cabeçalho (opcional)"
                value={headerFilter}
                onChangeText={setHeaderFilter}
                placeholder="Ex: Título repetido no topo das páginas"
                editable={!busy}
                leftIcon={<Type size={16} color={colors.muted} />}
              />
            </View>
          ) : (
            <View style={styles.formSection}>
              {/* Manual Audio Picker */}
              <Pressable
                disabled={busy}
                onPress={handlePickAudio}
                accessibilityRole="button"
                accessibilityLabel="Selecionar arquivo de áudio"
                style={({ pressed }) => [
                  styles.pickerCard,
                  audioFile && styles.pickerCardSelected,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.pickerIconWrap}>
                  <FileAudio2 size={22} color={colors.accent} />
                </View>
                <View style={styles.pickerTextWrap}>
                  <Text style={styles.pickerTitle}>
                    {audioFile ? audioFile.name : 'Áudio do livro (obrigatório)'}
                  </Text>
                  <Text style={styles.pickerSubtitle}>
                    {audioFile
                      ? `${formatFileSize(audioFile.size) || 'Selecionado'} · Toque para trocar`
                      : 'MP3, WAV, M4A, AAC, OGG, FLAC ou OPUS'}
                  </Text>
                </View>
              </Pressable>

              {/* Manual JSON Picker */}
              <Pressable
                disabled={busy}
                onPress={handlePickJson}
                accessibilityRole="button"
                accessibilityLabel="Selecionar mapa de palavras JSON"
                style={({ pressed }) => [
                  styles.pickerCard,
                  jsonFile && styles.pickerCardSelected,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.pickerIconWrap}>
                  <FileJson2 size={22} color={colors.accent} />
                </View>
                <View style={styles.pickerTextWrap}>
                  <Text style={styles.pickerTitle}>
                    {jsonFile ? jsonFile.name : 'Mapa de palavras JSON (obrigatório)'}
                  </Text>
                  <Text style={styles.pickerSubtitle}>
                    {jsonFile
                      ? `${formatFileSize(jsonFile.size) || 'Selecionado'} · Toque para trocar`
                      : 'Arquivo JSON com timestamps { p, i, f }'}
                  </Text>
                </View>
              </Pressable>

              {/* Optional PDF Picker */}
              <Pressable
                disabled={busy}
                onPress={handlePickManualPdf}
                accessibilityRole="button"
                accessibilityLabel="Selecionar PDF original opcional"
                style={({ pressed }) => [
                  styles.pickerCard,
                  manualPdfFile && styles.pickerCardSelected,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={styles.pickerIconWrap}>
                  <FileText size={22} color={colors.muted} />
                </View>
                <View style={styles.pickerTextWrap}>
                  <Text style={styles.pickerTitle}>
                    {manualPdfFile ? manualPdfFile.name : 'PDF original (opcional)'}
                  </Text>
                  <Text style={styles.pickerSubtitle}>
                    {manualPdfFile
                      ? `${formatFileSize(manualPdfFile.size) || 'Selecionado'} · Toque para trocar`
                      : 'Habilita o modo de leitura Folha Real'}
                  </Text>
                </View>
              </Pressable>
            </View>
          )}

          {/* Shared Metadata Fields */}
          <View style={styles.formSection}>
            <AppInput
              label="Título do livro"
              value={title}
              onChangeText={(val) => {
                setTitle(val)
                setIsTitleCustomized(true)
              }}
              placeholder="Ex: O Pequeno Príncipe"
              editable={!busy}
              leftIcon={<Type size={16} color={colors.muted} />}
            />

            <AppInput
              label="URL da capa (opcional)"
              value={coverUrl}
              onChangeText={setCoverUrl}
              placeholder="https://..."
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!busy}
              leftIcon={<ImageIcon size={16} color={colors.muted} />}
            />
          </View>

          {/* Error Banner */}
          {errorMessage ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <AlertTriangle size={18} color={colors.danger} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          {/* Conflict Banner */}
          {conflictBook ? (
            <View style={styles.conflictCard}>
              <Text style={styles.conflictTitle}>
                Já existe um livro chamado “{conflictBook.name}”
              </Text>
              <Text style={styles.conflictSubtitle}>
                Deseja substituir o livro existente pelos novos arquivos?
              </Text>
              <View style={styles.conflictActions}>
                <AppButton
                  title="Cancelar"
                  variant="ghost"
                  size="sm"
                  onPress={() => setConflictBook(null)}
                />
                <AppButton
                  title="Substituir existente"
                  variant="primary"
                  size="sm"
                  onPress={() => {
                    if (mode === 'ai') {
                      void submitAiMode(true)
                    } else {
                      void submitManualMode(true)
                    }
                  }}
                />
              </View>
            </View>
          ) : null}

          {/* Live Status & Logs Card */}
          {busy || statusMessage || logs.length > 0 ? (
            <View style={styles.statusCard}>
              <View style={styles.statusHeader}>
                <View style={styles.statusHeaderLeft}>
                  {progressPercent >= 100 ? (
                    <CheckCircle2 size={18} color={colors.success} />
                  ) : (
                    <Terminal size={18} color={colors.accent} />
                  )}
                  <Text style={styles.statusTitle} numberOfLines={2}>
                    {statusMessage || 'Processando...'}
                  </Text>
                </View>
                <Text style={[styles.statusPercent, typography.tabularNums]}>
                  {progressPercent}%
                </Text>
              </View>

              <ProgressBar
                progress={progressPercent}
                height={6}
                color={progressPercent >= 100 ? colors.success : colors.accent}
              />

              {partsInfo ? (
                <Text style={[styles.partsLabel, typography.tabularNums]}>
                  Parte {partsInfo.current} de {partsInfo.total}
                </Text>
              ) : null}

              {logs.length > 0 ? (
                <View style={styles.logsContainer}>
                  {logs.slice(-8).map((entry) => (
                    <Text
                      key={entry.id}
                      style={[
                        styles.logLine,
                        entry.nivel === 'ERROR' && styles.logError,
                        entry.nivel === 'SUCCESS' && styles.logSuccess,
                        entry.nivel === 'WARN' && styles.logWarn,
                      ]}
                    >
                      [{entry.tempo}] {entry.mensagem}
                    </Text>
                  ))}
                </View>
              ) : null}

              {busy ? (
                <View style={styles.statusActionsRow}>
                  <AppButton
                    title="Ver em Atividades"
                    variant="secondary"
                    size="sm"
                    onPress={() => router.push('/(tabs)/tasks')}
                    style={styles.flex}
                  />
                  <AppButton
                    title="Pausar monitor"
                    variant="ghost"
                    size="sm"
                    leftIcon={<X size={14} color={colors.ink} />}
                    onPress={handleCancelJob}
                  />
                </View>
              ) : createdBook ? (
                <AppButton
                  title="Ouvir audiolivro agora"
                  variant="primary"
                  fullWidth
                  leftIcon={<Play size={16} color={colors.accentForeground} />}
                  onPress={() => router.push(`/reader/${createdBook.id}`)}
                />
              ) : null}
            </View>
          ) : null}

          {/* Primary Submit CTA */}
          <AppButton
            title={
              mode === 'ai'
                ? 'Gerar audiolivro com IA'
                : 'Enviar para biblioteca'
            }
            variant="primary"
            size="lg"
            fullWidth
            loading={busy}
            leftIcon={
              mode === 'ai' ? (
                <Sparkles size={18} color={colors.accentForeground} />
              ) : (
                <Upload size={18} color={colors.accentForeground} />
              )
            }
            onPress={handleSubmit}
          />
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
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.base,
    paddingBottom: spacing.xxxl + spacing.xxl,
    gap: spacing.lg,
  },
  header: {
    gap: spacing.xs,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: colors.accent,
  },
  title: {
    fontFamily: typography.fontBrand,
    fontSize: typography.sizes.xxl,
    color: colors.ink,
  },
  subtitle: {
    fontSize: typography.sizes.sm,
    color: colors.muted,
    lineHeight: 20,
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  segmentButton: {
    flex: 1,
    minHeight: touchTargets.minIOS,
    borderRadius: radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  segmentButtonActive: {
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: 'rgba(224, 159, 76, 0.35)',
  },
  segmentText: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.muted,
  },
  segmentTextActive: {
    color: colors.ink,
    fontWeight: '700',
  },
  formSection: {
    gap: spacing.base,
  },
  pickerCard: {
    minHeight: 72,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  pickerCardSelected: {
    borderStyle: 'solid',
    borderColor: colors.accent,
    backgroundColor: colors.elevated,
  },
  cardPressed: {
    opacity: 0.8,
  },
  pickerIconWrap: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pickerTitle: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    color: colors.ink,
  },
  pickerSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  fieldBlock: {
    gap: spacing.sm,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  fieldLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.ink,
  },
  voiceGrid: {
    gap: spacing.sm,
  },
  voiceCard: {
    minHeight: 56,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    gap: 3,
  },
  voiceCardSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  voiceCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  voiceName: {
    fontSize: typography.sizes.md,
    fontWeight: '600',
    color: colors.ink,
  },
  voiceNameSelected: {
    color: colors.accent,
    fontWeight: '700',
  },
  localeBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.full,
    backgroundColor: colors.elevated,
  },
  localeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.muted,
  },
  voiceDesc: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  speedRow: {
    gap: spacing.sm,
  },
  speedPill: {
    minHeight: touchTargets.minIOS,
    minWidth: 68,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedPillActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  speedPillText: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.muted,
  },
  speedPillTextActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  rangeCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing.base,
    gap: spacing.sm,
  },
  rangeTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.ink,
  },
  rangeSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  rangeRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerMuted,
    borderWidth: 1,
    borderColor: 'rgba(248, 81, 73, 0.35)',
    borderRadius: radii.md,
    padding: spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: typography.sizes.sm,
    color: colors.danger,
    lineHeight: 19,
  },
  conflictCard: {
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: 'rgba(224, 159, 76, 0.4)',
    borderRadius: radii.lg,
    padding: spacing.base,
    gap: spacing.sm,
  },
  conflictTitle: {
    fontSize: typography.sizes.md,
    fontWeight: '700',
    color: colors.ink,
  },
  conflictSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  conflictActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  statusCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing.base,
    gap: spacing.md,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  statusHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  statusTitle: {
    flex: 1,
    fontSize: typography.sizes.sm,
    fontWeight: '600',
    color: colors.ink,
  },
  statusPercent: {
    fontSize: typography.sizes.md,
    fontWeight: '700',
    color: colors.accent,
  },
  partsLabel: {
    fontSize: typography.sizes.xs,
    color: colors.muted,
  },
  logsContainer: {
    backgroundColor: colors.background,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    gap: spacing.xs,
  },
  logLine: {
    fontFamily: typography.fontMono,
    fontSize: 11,
    color: colors.muted,
    lineHeight: 16,
  },
  logError: {
    color: colors.danger,
  },
  logSuccess: {
    color: colors.success,
  },
  logWarn: {
    color: colors.warning,
  },
  statusActionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
})
