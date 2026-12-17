import { useCallback, useEffect, useRef } from 'react'
import { AppState, Platform, type AppStateStatus } from 'react-native'
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio'
import Constants, { ExecutionEnvironment } from 'expo-constants'
import * as Haptics from 'expo-haptics'
import { apiFetch } from '@/shared/api/client'
import { kv } from '@/shared/storage/kv'
import { findWordIndex } from '@/shared/utils/format'
import type { WordTiming } from '@/types'
import {
  PLAYBACK_SPEEDS,
  SLEEP_TIMER_PRESETS,
  useAudioStore,
  type PlaybackSpeed,
} from './store'

const TIME_UI_THROTTLE_MS = 160
const PROGRESS_SAVE_INTERVAL_MS = 12_000
const SUPPORTS_LOCK_SCREEN_CONTROLS =
  Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient

export interface UseAudioControllerOptions {
  bookId: string | null
  title: string
  coverUrl?: string | null
  audioUrl: string | null
  words: WordTiming[]
  initialDuration?: number | null
  initialListenedSeconds?: number
  onWordChange?: (wordIndex: number, currentTime: number) => void
  onDurationResolved?: (durationSeconds: number) => void
}

export interface AudioController {
  play: () => void
  pause: () => void
  togglePlayback: () => void
  seekTo: (seconds: number, options?: { preservePause?: boolean; forcePlay?: boolean }) => void
  seekToWord: (wordIndex: number, options?: { preservePause?: boolean; forcePlay?: boolean }) => void
  skip: (deltaSeconds: number) => void
  cycleSpeed: () => PlaybackSpeed
  setSpeed: (speed: PlaybackSpeed) => void
  cycleSleepTimer: () => number | null
  setSleepTimer: (minutes: number | null) => void
  saveProgressNow: (overrideTime?: number) => void
  getCurrentTime: () => number
}

function progressStorageKey(bookId: string | null, title: string): string {
  const key = (bookId || title || 'book').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')
  return `auditeca_progress_${key}`
}

export function useAudioController({
  bookId,
  title,
  coverUrl,
  audioUrl,
  words,
  initialDuration,
  initialListenedSeconds = 0,
  onWordChange,
  onDurationResolved,
}: UseAudioControllerOptions): AudioController {
  const player = useAudioPlayer(audioUrl ?? null, {
    updateInterval: 60,
  })

  const wordsRef = useRef<WordTiming[]>(words)
  const onWordChangeRef = useRef(onWordChange)
  const onDurationResolvedRef = useRef(onDurationResolved)
  const bookIdRef = useRef(bookId)
  const titleRef = useRef(title)
  const audioUrlRef = useRef<string | null>(audioUrl)

  useEffect(() => {
    wordsRef.current = words
    onWordChangeRef.current = onWordChange
    onDurationResolvedRef.current = onDurationResolved
    bookIdRef.current = bookId
    titleRef.current = title
    audioUrlRef.current = audioUrl
  }, [audioUrl, bookId, onDurationResolved, onWordChange, title, words])

  const currentTimeRef = useRef(0)
  const lastUiTimeUpdateRef = useRef(0)
  const lastProgressSaveRef = useRef(0)
  const lastSampleRef = useRef<{ position: number; wallMs: number } | null>(null)
  const durationPersistedRef = useRef<string | null>(null)
  const prevBookIdRef = useRef<string | null>(bookId)

  // Reset local refs cleanly when switching to a different book
  useEffect(() => {
    if (prevBookIdRef.current && bookId && prevBookIdRef.current !== bookId) {
      currentTimeRef.current = 0
      lastUiTimeUpdateRef.current = 0
      lastProgressSaveRef.current = 0
      lastSampleRef.current = null
      durationPersistedRef.current = null
    }
    prevBookIdRef.current = bookId
  }, [bookId])

  // Configure background audio mode once
  useEffect(() => {
    let mounted = true
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(() => {
      if (!mounted) return
    })
    return () => {
      mounted = false
    }
  }, [])

  // Sync metadata into store
  useEffect(() => {
    const store = useAudioStore.getState()
    const fallbackDuration =
      initialDuration && initialDuration > 0
        ? initialDuration
        : words.length > 0
          ? Math.max(1, (words[words.length - 1]?.f ?? 1) + 0.5)
          : 0

    store.setBookMeta({
      bookId,
      title,
      coverUrl: coverUrl ?? null,
      audioUrl,
      duration: fallbackDuration,
    })

    if (initialListenedSeconds > 0 && store.listenedSeconds < initialListenedSeconds) {
      store.setListenedSeconds(initialListenedSeconds)
    }
  }, [audioUrl, bookId, coverUrl, initialDuration, initialListenedSeconds, title, words])

  // Lock screen metadata when audioUrl & title are available (skipped on web and Expo Go)
  useEffect(() => {
    if (!SUPPORTS_LOCK_SCREEN_CONTROLS || !audioUrl || !title) return
    try {
      player.setActiveForLockScreen(
        true,
        {
          title,
          artist: 'Auditeca',
          artworkUrl: coverUrl ?? undefined,
        },
        {
          showSeekBackward: true,
          showSeekForward: true,
        }
      )
    } catch {
      // Lock screen controls may be unsupported on web/simulator
    }
    return () => {
      try {
        player.clearLockScreenControls()
      } catch {}
    }
  }, [audioUrl, coverUrl, player, title])

  // Apply playback rate whenever speed changes or audio loads
  const speed = useAudioStore((s) => s.speed)
  useEffect(() => {
    try {
      player.setPlaybackRate(speed, 'high')
    } catch {
      // Safe fallback
    }
  }, [player, speed, audioUrl])

  const saveProgressNow = useCallback((overrideTime?: number) => {
    const store = useAudioStore.getState()
    const nextTime = Math.max(
      0,
      Number.isFinite(overrideTime) ? (overrideTime as number) : currentTimeRef.current
    )
    const maxDur = store.duration > 0 ? store.duration : nextTime
    const clampedTime = store.duration > 0 ? Math.min(nextTime, maxDur) : nextTime

    lastProgressSaveRef.current = Date.now()
    const storageKey = progressStorageKey(bookIdRef.current, titleRef.current)
    void kv.setItem(storageKey, String(clampedTime)).catch(() => {})

    if (!bookIdRef.current && !titleRef.current) return

    void apiFetch('/api/progress', {
      method: 'PUT',
      body: {
        ...(bookIdRef.current ? { bookId: bookIdRef.current } : { bookName: titleRef.current }),
        currentTime: clampedTime,
        ...(store.listenedSeconds > 0 ? { listenedSeconds: Math.round(store.listenedSeconds) } : {}),
      },
    }).catch(() => {
      // Offline-resilient: progress is already persisted locally in kv
    })
  }, [])

  const syncFromTime = useCallback((nextTime: number, forceUiUpdate = false) => {
    const safeTime = Math.max(0, Number.isFinite(nextTime) ? nextTime : 0)
    currentTimeRef.current = safeTime

    const store = useAudioStore.getState()
    const currentWords = wordsRef.current
    if (currentWords.length > 0) {
      const idx = Math.max(0, findWordIndex(currentWords, safeTime))
      if (idx !== store.activeWordIndex) {
        store.setActiveWordIndex(idx)
        onWordChangeRef.current?.(idx, safeTime)
      } else if (forceUiUpdate) {
        onWordChangeRef.current?.(idx, safeTime)
      }
    }

    const now = Date.now()
    if (forceUiUpdate || now - lastUiTimeUpdateRef.current >= TIME_UI_THROTTLE_MS) {
      lastUiTimeUpdateRef.current = now
      store.setTime(safeTime)
    }
  }, [])

  // Re-sync word index immediately once the word map arrives
  useEffect(() => {
    if (words.length > 0) {
      syncFromTime(currentTimeRef.current, true)
    }
  }, [words, syncFromTime])

  // Subscribe to native expo-audio playbackStatusUpdate events
  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', (status) => {
      const store = useAudioStore.getState()
      const now = Date.now()

      if (status.isLoaded && !store.isAudioReady) {
        store.setIsAudioReady(true)
      }

      if (Number.isFinite(status.duration) && status.duration > 0) {
        if (Math.abs(store.duration - status.duration) >= 0.5) {
          store.setDuration(status.duration)
        }
        const persistKey = `${bookIdRef.current}:${Math.round(status.duration)}`
        if (bookIdRef.current && durationPersistedRef.current !== persistKey) {
          durationPersistedRef.current = persistKey
          onDurationResolvedRef.current?.(status.duration)
        }
      }

      if (status.playing !== store.playing) {
        store.setPlaying(status.playing)
        if (!status.playing) {
          lastSampleRef.current = null
        }
      }

      const pos = Number.isFinite(status.currentTime) ? status.currentTime : currentTimeRef.current
      syncFromTime(pos, !status.playing)

      // Track confirmed listening time
      if (status.playing) {
        const sample = lastSampleRef.current
        if (sample) {
          const wallDelta = (now - sample.wallMs) / 1000
          const mediaDelta = pos - sample.position
          const playbackRate = Math.max(store.speed, 0.25)
          const effectiveDelta = mediaDelta / playbackRate
          if (wallDelta > 0 && wallDelta <= 15 && effectiveDelta > 0) {
            store.addListenedSeconds(Math.min(wallDelta, effectiveDelta))
          }
        }
        lastSampleRef.current = { position: pos, wallMs: now }

        // Throttled remote progress persistence every 12s
        if (now - lastProgressSaveRef.current >= PROGRESS_SAVE_INTERVAL_MS) {
          saveProgressNow(pos)
        }
      }

      if (status.didJustFinish) {
        store.setPlaying(false)
        lastSampleRef.current = null
        saveProgressNow(store.duration || pos)
      }
    })

    return () => {
      subscription.remove()
    }
  }, [player, saveProgressNow, syncFromTime])

  // Simulated fallback timer if no audioUrl is loaded (e.g. demo/offline mode with words only)
  useEffect(() => {
    if (audioUrl) return
    let timer: ReturnType<typeof setInterval> | null = null
    let lastWall = Date.now()

    const unsubscribe = useAudioStore.subscribe((state, prevState) => {
      if (state.playing === prevState.playing) return
      if (state.playing) {
        lastWall = Date.now()
        timer = setInterval(() => {
          const s = useAudioStore.getState()
          if (!s.playing) return
          const now = Date.now()
          const dt = Math.min(0.25, (now - lastWall) / 1000)
          lastWall = now
          const next = Math.min(s.duration || 1, currentTimeRef.current + dt * s.speed)
          syncFromTime(next, false)
          if (next >= (s.duration || 1)) {
            s.setPlaying(false)
          }
        }, 120)
      } else if (timer) {
        clearInterval(timer)
        timer = null
      }
    })

    return () => {
      unsubscribe()
      if (timer) clearInterval(timer)
    }
  }, [audioUrl, syncFromTime])

  // Sleep timer 1s countdown while playing
  useEffect(() => {
    const interval = setInterval(() => {
      const store = useAudioStore.getState()
      if (!store.playing || store.sleepTimerRemainingSeconds === null) return
      const expired = store.tickSleepTimer()
      if (expired) {
        try {
          player.pause()
        } catch {}
        store.setPlaying(false)
        saveProgressNow()
      }
    }, 1000)

    return () => clearInterval(interval)
  }, [player, saveProgressNow])

  // AppState resync when returning from background
  useEffect(() => {
    const handleAppState = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        try {
          const pos = player.currentTime
          if (Number.isFinite(pos) && pos >= 0) {
            syncFromTime(pos, true)
          }
          useAudioStore.getState().setPlaying(Boolean(player.playing))
        } catch {}
      } else if (nextState === 'background' || nextState === 'inactive') {
        saveProgressNow()
      }
    }

    const sub = AppState.addEventListener('change', handleAppState)
    return () => sub.remove()
  }, [player, saveProgressNow, syncFromTime])

  // Persist progress on unmount
  useEffect(() => {
    return () => {
      saveProgressNow()
    }
  }, [saveProgressNow])

  const play = useCallback(() => {
    const store = useAudioStore.getState()
    if (audioUrlRef.current) {
      try {
        player.play()
      } catch {}
    }
    store.setPlaying(true)
  }, [player])

  const pause = useCallback(() => {
    const store = useAudioStore.getState()
    if (audioUrlRef.current) {
      try {
        player.pause()
      } catch {}
    }
    store.setPlaying(false)
    lastSampleRef.current = null
    saveProgressNow()
  }, [player, saveProgressNow])

  const togglePlayback = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    if (useAudioStore.getState().playing) {
      pause()
    } else {
      play()
    }
  }, [pause, play])

  // Register global toggle handler for MiniPlayer
  useEffect(() => {
    useAudioStore.getState().registerToggleHandler(togglePlayback)
    return () => {
      useAudioStore.getState().registerToggleHandler(null)
    }
  }, [togglePlayback])

  const seekTo = useCallback(
    (seconds: number, options?: { preservePause?: boolean; forcePlay?: boolean }) => {
      const store = useAudioStore.getState()
      const maxDur = store.duration > 0 ? store.duration : Math.max(seconds, 0)
      const clamped = Math.max(0, Math.min(seconds, maxDur))
      const wasPlaying = store.playing

      lastSampleRef.current = null
      syncFromTime(clamped, true)

      if (audioUrlRef.current) {
        void player.seekTo(clamped).catch(() => {})
        if (options?.forcePlay || (!options?.preservePause && wasPlaying)) {
          try {
            player.play()
            store.setPlaying(true)
          } catch {}
        }
      } else if (options?.forcePlay) {
        store.setPlaying(true)
      }

      saveProgressNow(clamped)
    },
    [player, saveProgressNow, syncFromTime]
  )

  const seekToWord = useCallback(
    (wordIndex: number, options?: { preservePause?: boolean; forcePlay?: boolean }) => {
      const targetWord = wordsRef.current[wordIndex]
      if (!targetWord) return
      const store = useAudioStore.getState()
      store.setActiveWordIndex(wordIndex)
      seekTo(targetWord.i, options)
    },
    [seekTo]
  )

  const skip = useCallback(
    (deltaSeconds: number) => {
      void Haptics.selectionAsync().catch(() => {})
      const current = audioUrlRef.current
        ? Number.isFinite(player.currentTime)
          ? player.currentTime
          : currentTimeRef.current
        : currentTimeRef.current
      seekTo(current + deltaSeconds, { preservePause: !useAudioStore.getState().playing })
    },
    [player, seekTo]
  )

  const cycleSpeed = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    const next = useAudioStore.getState().cycleSpeed()
    try {
      player.setPlaybackRate(next)
    } catch {}
    return next
  }, [player])

  const setSpeed = useCallback(
    (nextSpeed: PlaybackSpeed) => {
      if (!PLAYBACK_SPEEDS.includes(nextSpeed)) return
      useAudioStore.getState().setSpeed(nextSpeed)
      try {
        player.setPlaybackRate(nextSpeed)
      } catch {}
    },
    [player]
  )

  const cycleSleepTimer = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {})
    const current = useAudioStore.getState().sleepTimerMinutes
    const idx = SLEEP_TIMER_PRESETS.indexOf(current as (typeof SLEEP_TIMER_PRESETS)[number])
    const next = SLEEP_TIMER_PRESETS[(idx + 1) % SLEEP_TIMER_PRESETS.length]
    useAudioStore.getState().setSleepTimer(next)
    return next
  }, [])

  const setSleepTimer = useCallback((minutes: number | null) => {
    useAudioStore.getState().setSleepTimer(minutes)
  }, [])

  const getCurrentTime = useCallback(() => currentTimeRef.current, [])

  return {
    play,
    pause,
    togglePlayback,
    seekTo,
    seekToWord,
    skip,
    cycleSpeed,
    setSpeed,
    cycleSleepTimer,
    setSleepTimer,
    saveProgressNow,
    getCurrentTime,
  }
}
