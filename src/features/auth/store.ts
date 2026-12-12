import { create } from 'zustand'
import { ApiError } from '@/shared/api/client'
import {
  clearAllStoredAuth,
  fetchSession,
  getCachedUser,
  getStoredDemoMode,
  getStoredSessionCredentials,
  setCachedUser,
  setStoredDemoMode,
  signInWithEmail,
  signOutSession,
  signUpWithEmail,
  type AuthUser,
} from './api'

export type { AuthUser }

const DEMO_USER: AuthUser = {
  id: 'demo-user-offline',
  name: 'Leitor Visitante',
  email: 'demo@auditeca.app',
}

export interface AuthState {
  user: AuthUser | null
  token: string | null
  isLoading: boolean
  isAuthenticated: boolean
  isDemoMode: boolean
  hydrateSession: () => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  signUp: (name: string, email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  enterDemoMode: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  isLoading: true,
  isAuthenticated: false,
  isDemoMode: false,

  hydrateSession: async () => {
    set({ isLoading: true })

    try {
      const isDemo = await getStoredDemoMode()
      if (isDemo) {
        set({
          user: DEMO_USER,
          token: 'demo-offline-token',
          isAuthenticated: true,
          isDemoMode: true,
          isLoading: false,
        })
        return
      }

      const [{ token, cookie }, cachedUser] = await Promise.all([
        getStoredSessionCredentials(),
        getCachedUser(),
      ])

      if (!token && !cookie && !cachedUser) {
        set({
          user: null,
          token: null,
          isAuthenticated: false,
          isDemoMode: false,
          isLoading: false,
        })
        return
      }

      try {
        const session = await fetchSession()
        if (session?.user) {
          set({
            user: session.user,
            token: session.token ?? token,
            isAuthenticated: true,
            isDemoMode: false,
            isLoading: false,
          })
          return
        }

        await clearAllStoredAuth()
        set({
          user: null,
          token: null,
          isAuthenticated: false,
          isDemoMode: false,
          isLoading: false,
        })
      } catch (error) {
        const isNetworkError =
          error instanceof ApiError && (error.status === 0 || error.status === 408)

        if (isNetworkError && cachedUser) {
          set({
            user: cachedUser,
            token,
            isAuthenticated: true,
            isDemoMode: false,
            isLoading: false,
          })
          return
        }

        await clearAllStoredAuth()
        set({
          user: null,
          token: null,
          isAuthenticated: false,
          isDemoMode: false,
          isLoading: false,
        })
      }
    } catch {
      set({
        user: null,
        token: null,
        isAuthenticated: false,
        isDemoMode: false,
        isLoading: false,
      })
    }
  },

  signIn: async (email: string, password: string) => {
    const result = await signInWithEmail(email, password)
    set({
      user: result.user,
      token: result.token,
      isAuthenticated: true,
      isDemoMode: false,
      isLoading: false,
    })
  },

  signUp: async (name: string, email: string, password: string) => {
    const result = await signUpWithEmail(name, email, password)
    set({
      user: result.user,
      token: result.token,
      isAuthenticated: true,
      isDemoMode: false,
      isLoading: false,
    })
  },

  signOut: async () => {
    await signOutSession()
    set({
      user: null,
      token: null,
      isAuthenticated: false,
      isDemoMode: false,
      isLoading: false,
    })
  },

  enterDemoMode: async () => {
    await Promise.all([setCachedUser(DEMO_USER), setStoredDemoMode(true)])
    set({
      user: DEMO_USER,
      token: 'demo-offline-token',
      isAuthenticated: true,
      isDemoMode: true,
      isLoading: false,
    })
  },
}))
