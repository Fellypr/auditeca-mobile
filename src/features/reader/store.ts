import { create } from 'zustand'
import { kv } from '@/shared/storage/kv'
import type { HighlightStyle, ReaderViewMode, ReadingTheme } from '@/types'

export type ReaderFontFamily = 'System' | 'Georgia' | 'RobotoSlab' | 'Monospace'
export type PdfZoomPreset = 1.0 | 1.12 | 1.25

const READER_PREFS_KEY = 'auditeca_reader_preferences_v1'

interface PersistedReaderPrefs {
  theme: ReadingTheme
  font: ReaderFontFamily
  fontSize: number
  lineHeight: number
  highlight: HighlightStyle
  viewMode: ReaderViewMode
  pdfZoom: PdfZoomPreset
}

export interface ReaderStoreState extends PersistedReaderPrefs {
  hydrated: boolean
  hydrate: () => Promise<void>
  setTheme: (theme: ReadingTheme) => void
  setFont: (font: ReaderFontFamily) => void
  setFontSize: (size: number) => void
  increaseFontSize: () => void
  decreaseFontSize: () => void
  setLineHeight: (lineHeight: number) => void
  setHighlight: (highlight: HighlightStyle) => void
  setViewMode: (viewMode: ReaderViewMode) => void
  setPdfZoom: (zoom: PdfZoomPreset) => void
}

const DEFAULT_PREFS: PersistedReaderPrefs = {
  theme: 'sepia',
  font: 'Georgia',
  fontSize: 19,
  lineHeight: 1.7,
  highlight: 'blue',
  viewMode: 'sheet',
  pdfZoom: 1.0,
}

function persistPrefs(state: PersistedReaderPrefs) {
  void kv.setJSON(READER_PREFS_KEY, {
    theme: state.theme,
    font: state.font,
    fontSize: state.fontSize,
    lineHeight: state.lineHeight,
    highlight: state.highlight,
    viewMode: state.viewMode,
    pdfZoom: state.pdfZoom,
  })
}

export const useReaderStore = create<ReaderStoreState>((set, get) => ({
  ...DEFAULT_PREFS,
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return
    const saved = await kv.getJSON<Partial<PersistedReaderPrefs>>(READER_PREFS_KEY)
    if (saved) {
      set({
        theme:
          saved.theme === 'sepia' || saved.theme === 'light' || saved.theme === 'night'
            ? saved.theme
            : DEFAULT_PREFS.theme,
        font:
          saved.font === 'System' ||
          saved.font === 'Georgia' ||
          saved.font === 'RobotoSlab' ||
          saved.font === 'Monospace'
            ? saved.font
            : DEFAULT_PREFS.font,
        fontSize:
          typeof saved.fontSize === 'number'
            ? Math.min(30, Math.max(16, Math.round(saved.fontSize)))
            : DEFAULT_PREFS.fontSize,
        lineHeight:
          typeof saved.lineHeight === 'number'
            ? Math.min(2.2, Math.max(1.3, saved.lineHeight))
            : DEFAULT_PREFS.lineHeight,
        highlight:
          saved.highlight === 'blue' ||
          saved.highlight === 'underline' ||
          saved.highlight === 'focus'
            ? saved.highlight
            : DEFAULT_PREFS.highlight,
        viewMode:
          saved.viewMode === 'sheet' || saved.viewMode === 'text'
            ? saved.viewMode
            : DEFAULT_PREFS.viewMode,
        pdfZoom:
          saved.pdfZoom === 1.0 || saved.pdfZoom === 1.12 || saved.pdfZoom === 1.25
            ? saved.pdfZoom
            : DEFAULT_PREFS.pdfZoom,
        hydrated: true,
      })
    } else {
      set({ hydrated: true })
    }
  },

  setTheme: (theme) => {
    set({ theme })
    persistPrefs(get())
  },

  setFont: (font) => {
    set({ font })
    persistPrefs(get())
  },

  setFontSize: (size) => {
    const clamped = Math.min(30, Math.max(16, Math.round(size)))
    set({ fontSize: clamped })
    persistPrefs(get())
  },

  increaseFontSize: () => {
    const next = Math.min(30, get().fontSize + 1)
    set({ fontSize: next })
    persistPrefs(get())
  },

  decreaseFontSize: () => {
    const next = Math.max(16, get().fontSize - 1)
    set({ fontSize: next })
    persistPrefs(get())
  },

  setLineHeight: (lineHeight) => {
    const clamped = Math.min(2.2, Math.max(1.3, Math.round(lineHeight * 10) / 10))
    set({ lineHeight: clamped })
    persistPrefs(get())
  },

  setHighlight: (highlight) => {
    set({ highlight })
    persistPrefs(get())
  },

  setViewMode: (viewMode) => {
    set({ viewMode })
    persistPrefs(get())
  },

  setPdfZoom: (pdfZoom) => {
    set({ pdfZoom })
    persistPrefs(get())
  },
}))
