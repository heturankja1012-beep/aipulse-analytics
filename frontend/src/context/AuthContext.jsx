import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, apiFetch, getToken, setToken } from '../lib/api.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  const logout = useCallback(() => {
    setToken(null)
    setUser(null)
  }, [])

  useEffect(() => {
    let active = true
    if (!getToken()) {
      setLoading(false)
      return undefined
    }
    apiFetch('/api/auth/me')
      .then((data) => {
        if (active) setUser(data)
      })
      .catch(() => {
        if (active) {
          setToken(null)
          setUser(null)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const handler = () => {
      setUser(null)
      setToken(null)
    }
    window.addEventListener('aipulse:unauthorized', handler)
    return () => window.removeEventListener('aipulse:unauthorized', handler)
  }, [])

  const login = useCallback(async (email, password) => {
    const data = await apiFetch('/api/auth/login', { method: 'POST', body: { email, password }, auth: false })
    setToken(data.access_token)
    setUser(data.user)
    return data.user
  }, [])

  const register = useCallback(async (fullName, email, password) => {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { full_name: fullName, email, password },
      auth: false,
    })
    setToken(data.access_token)
    setUser(data.user)
    return data.user
  }, [])

  const refreshUser = useCallback(async () => {
    const data = await api.get('/api/auth/me')
    setUser(data)
    return data
  }, [])

  const value = { user, loading, login, register, logout, refreshUser, setUser }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
