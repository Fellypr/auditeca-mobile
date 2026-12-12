import { Platform, type TextStyle } from 'react-native'
import type { BookmarkCategoryId, ReadingTheme } from '@/types'

export const colors = {
  background: '#0B1117',
  surface: '#121922',
  surfaceAlt: '#10171F',
  elevated: '#192330',
  accent: '#E09F4C',
  accentPressed: '#CC8A36',
  accentForeground: '#0B1117',
  accentMuted: 'rgba(224, 159, 76, 0.16)',
  accentGlow: 'rgba(224, 159, 76, 0.28)',
  ink: '#F5F2EB',
  muted: '#93A1B0',
  subtle: '#687787',
  border: 'rgba(224, 172, 92, 0.14)',
  borderStrong: '#252D35',
  success: '#3FB950',
  info: '#3882C7',
  warning: '#F59E0B',
  danger: '#F85149',
  dangerMuted: 'rgba(248, 81, 73, 0.16)',
  overlay: 'rgba(5, 8, 12, 0.72)',
  transparent: 'transparent',
} as const

export interface ReadingThemeTokens {
  id: ReadingTheme
  label: string
  background: string
  surface: string
  text: string
  muted: string
  border: string
  activeWordBg: string
  activeWordText: string
  activeWordUnderline: string
}

export const readingThemes: Record<ReadingTheme, ReadingThemeTokens> = {
  sepia: {
    id: 'sepia',
    label: 'Âmbar Sepia',
    background: '#F6F0E4',
    surface: '#EFE6D5',
    text: '#2B2118',
    muted: '#73614E',
    border: 'rgba(43, 33, 24, 0.12)',
    activeWordBg: 'rgba(224, 159, 76, 0.36)',
    activeWordText: '#1A120B',
    activeWordUnderline: '#C97B1D',
  },
  light: {
    id: 'light',
    label: 'Papel Claro',
    background: '#FFFFFF',
    surface: '#F4F5F7',
    text: '#161B22',
    muted: '#5A6572',
    border: 'rgba(22, 27, 34, 0.10)',
    activeWordBg: 'rgba(56, 130, 199, 0.24)',
    activeWordText: '#0B1117',
    activeWordUnderline: '#3882C7',
  },
  night: {
    id: 'night',
    label: 'Dark Velvet',
    background: '#141519',
    surface: '#1C1E24',
    text: '#E6E2D8',
    muted: '#8F98A3',
    border: 'rgba(245, 242, 235, 0.10)',
    activeWordBg: 'rgba(224, 159, 76, 0.32)',
    activeWordText: '#FFF8EC',
    activeWordUnderline: '#E09F4C',
  },
}

export const bookmarkColors: Record<BookmarkCategoryId, string> = {
  conceito: '#3882C7',
  ideia: '#3FB950',
  duvida: '#A855F7',
  'ponto-chave': '#E09F4C',
  colorido: '#EC4899',
}

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const

export const radii = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 999,
} as const

export const touchTargets = {
  minIOS: 44,
  minAndroid: 48,
  min: Platform.OS === 'ios' ? 44 : 48,
  buttonHeight: 48,
  compactHeight: 44,
} as const

export const typography = {
  fontBrand: 'RobotoSlab_700Bold',
  fontBrandSemiBold: 'RobotoSlab_600SemiBold',
  fontBrandMedium: 'RobotoSlab_500Medium',
  fontBrandRegular: 'RobotoSlab_400Regular',
  fontSans: Platform.select({
    ios: 'System',
    android: 'Roboto',
    default: 'System',
  }),
  fontSerif: Platform.select({
    ios: 'Georgia',
    android: 'serif',
    default: 'Georgia',
  }),
  fontMono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'monospace',
  }),
  sizes: {
    xs: 12,
    sm: 13,
    md: 15,
    base: 16,
    lg: 18,
    xl: 22,
    xxl: 28,
    hero: 32,
  },
  tabularNums: {
    fontVariant: ['tabular-nums'],
  } as TextStyle,
} as const

export const shadows = {
  card: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.32,
      shadowRadius: 16,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }),
  floating: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.44,
      shadowRadius: 24,
    },
    android: {
      elevation: 10,
    },
    default: {},
  }),
} as const

export const theme = {
  colors,
  readingThemes,
  bookmarkColors,
  spacing,
  radii,
  touchTargets,
  typography,
  shadows,
} as const
