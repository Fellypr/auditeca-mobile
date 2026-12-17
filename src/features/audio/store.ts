import { create } from 'zustand'

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number]

export const SLEEP_TIMER_PRESETS = [null, 5, 15, 30, 45, 60] as const

export interface AudioStoreState {
  // High-frequency scrubber value (~160ms throttle) — subscribe ONLY in scrubber/clock components
  time: number
  // Discrete word index — updated ONLY when binary search index changes
  activeWordIndex: number
  duration: number
  playing: boolean
  speed: PlaybackSpeed
  bookId: string | null
  title: string
  coverUrl: string | null
  audioUrl: string | null
  isAudioReady: boolean
  sleepTimerMinutes: number | null
  sleepTimerRemainingSeconds: number | null
  listenedSeconds: number
  toggleHandler: (() => void) | null

  // Actions
  setBookMeta: (meta: {
    bookId: string | null
    title: string
    coverUrl?: string | null
    audioUrl?: string | null
    duration?: number
  }) => void
  setTime: (time: number) => void
  setActiveWordIndex: (index: number) => void
  setDuration: (duration: number) => void
  setPlaying: (playing: boolean) => void
  setSpeed: (speed: PlaybackSpeed) => void
  cycleSpeed: () => PlaybackSpeed
  setIsAudioReady: (ready: boolean) => void
  setSleepTimer: (minutes: number | null) => void
  tickSleepTimer: () => boolean
  setListenedSeconds: (seconds: number) => void
  addListenedSeconds: (delta: number) => void
  registerToggleHandler: (handler: (() => void) | null) => void
  resetPlayback: () => void
}

export const useAudioStore = create<AudioStoreState>((set, get) => ({
  time: 0,
  activeWordIndex: 0,
  duration: 0,
  playing: false,
  speed: 1,
  bookId: null,
  title: '',
  coverUrl: null,
  audioUrl: null,
  isAudioReady: false,
  sleepTimerMinutes: null,
  sleepTimerRemainingSeconds: null,
  listenedSeconds: 0,
  toggleHandler: null,

  setBookMeta: (meta) =>
    set((state) => {
      const switchedBook = Boolean(meta.bookId && state.bookId && meta.bookId !== state.bookId)
      return {
        bookId: meta.bookId,
        title: meta.title,
        coverUrl: meta.coverUrl !== undefined ? meta.coverUrl : state.coverUrl,
        audioUrl: meta.audioUrl !== undefined ? meta.audioUrl : state.audioUrl,
        duration:
          typeof meta.duration === 'number' && Number.isFinite(meta.duration) && meta.duration > 0
            ? meta.duration
            : switchedBook
              ? 0
              : state.duration,
        ...(switchedBook
          ? {
              time: 0,
              activeWordIndex: 0,
              playing: false,
              isAudioReady: false,
              listenedSeconds: 0,
              sleepTimerMinutes: null,
              sleepTimerRemainingSeconds: null,
            }
          : {}),
      }
    }),

  setTime: (time) => {
    const safe = Number.isFinite(time) && time >= 0 ? time : 0
    if (Math.abs(get().time - safe) < 0.01) return
    set({ time: safe })
  },

  setActiveWordIndex: (index) => {
    if (get().activeWordIndex === index) return
    set({ activeWordIndex: index })
  },

  setDuration: (duration) => {
    const safe = Number.isFinite(duration) && duration > 0 ? duration : 0
    if (Math.abs(get().duration - safe) < 0.05) return
    set({ duration: safe })
  },

  setPlaying: (playing) => {
    if (get().playing === playing) return
    set({ playing })
  },

  setSpeed: (speed) => {
    if (get().speed === speed) return
    set({ speed })
  },

  cycleSpeed: () => {
    const current = get().speed
    const currentIdx = PLAYBACK_SPEEDS.indexOf(current)
    const next = PLAYBACK_SPEEDS[(currentIdx + 1) % PLAYBACK_SPEEDS.length]
    set({ speed: next })
    return next
  },

  setIsAudioReady: (isAudioReady) => {
    if (get().isAudioReady === isAudioReady) return
    set({ isAudioReady })
  },

  setSleepTimer: (minutes) => {
    if (minutes === null || minutes <= 0) {
      set({ sleepTimerMinutes: null, sleepTimerRemainingSeconds: null })
      return
    }
    set({
      sleepTimerMinutes: minutes,
      sleepTimerRemainingSeconds: Math.round(minutes * 60),
    })
  },

  tickSleepTimer: () => {
    const remaining = get().sleepTimerRemainingSeconds
    if (remaining === null) return false
    if (remaining <= 1) {
      set({ sleepTimerMinutes: null, sleepTimerRemainingSeconds: null })
      return true
    }
    set({ sleepTimerRemainingSeconds: remaining - 1 })
    return false
  },

  setListenedSeconds: (seconds) => {
    const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0
    set({ listenedSeconds: safe })
  },

  addListenedSeconds: (delta) => {
    if (!Number.isFinite(delta) || delta <= 0) return
    set((state) => ({ listenedSeconds: state.listenedSeconds + delta }))
  },

  registerToggleHandler: (toggleHandler) => set({ toggleHandler }),

  resetPlayback: () =>
    set({
      time: 0,
      activeWordIndex: 0,
      playing: false,
      isAudioReady: false,
      sleepTimerMinutes: null,
      sleepTimerRemainingSeconds: null,
    }),
}))
