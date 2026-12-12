import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'

const memoryCache = new Map<string, string>()

function sanitizeSecureKey(key: string): string {
  // SecureStore only allows alphanumeric characters, ".", "-", and "_"
  return key.replace(/[^a-zA-Z0-9._-]/g, '_')
}

function isWebStorageAvailable(): boolean {
  return Platform.OS === 'web' && typeof globalThis !== 'undefined' && 'localStorage' in globalThis
}

export async function getItem(key: string): Promise<string | null> {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) ?? null
  }

  try {
    if (isWebStorageAvailable()) {
      const value = globalThis.localStorage.getItem(key)
      if (value !== null) memoryCache.set(key, value)
      return value
    }

    const value = await SecureStore.getItemAsync(sanitizeSecureKey(key))
    if (value !== null) memoryCache.set(key, value)
    return value
  } catch {
    return memoryCache.get(key) ?? null
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  memoryCache.set(key, value)

  try {
    if (isWebStorageAvailable()) {
      globalThis.localStorage.setItem(key, value)
      return
    }

    await SecureStore.setItemAsync(sanitizeSecureKey(key), value)
  } catch {
    // Keep in-memory fallback when SecureStore is unavailable (e.g. >2KB payload or simulator restriction)
  }
}

export async function removeItem(key: string): Promise<void> {
  memoryCache.delete(key)

  try {
    if (isWebStorageAvailable()) {
      globalThis.localStorage.removeItem(key)
      return
    }

    await SecureStore.deleteItemAsync(sanitizeSecureKey(key))
  } catch {
    // Ignore storage deletion errors
  }
}

export async function getJSON<T>(key: string): Promise<T | null> {
  const raw = await getItem(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function setJSON<T>(key: string, value: T): Promise<void> {
  await setItem(key, JSON.stringify(value))
}

export function getSync(key: string): string | null {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) ?? null
  }
  if (isWebStorageAvailable()) {
    try {
      const value = globalThis.localStorage.getItem(key)
      if (value !== null) memoryCache.set(key, value)
      return value
    } catch {
      return null
    }
  }
  return null
}

export function setSync(key: string, value: string): void {
  memoryCache.set(key, value)
  void setItem(key, value)
}

export const kv = {
  getItem,
  setItem,
  removeItem,
  getJSON,
  setJSON,
  getSync,
  setSync,
}
