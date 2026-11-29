import type { Message } from '../types'
import { apiUrl } from './api'

export type StreamResult = { conversationId: string; model: string; route: string; sources: Array<{ id: string; title: string; url?: string }> }

function csrfToken() {
  return document.cookie.split('; ').find((item) => item.startsWith('luma_csrf='))?.slice('luma_csrf='.length) || ''
}

// When the short-lived access cookie has expired (15 min) but the refresh
// cookie is still valid, a request can 401 once. Retry it a single time after
// rotating the session via /api/auth/refresh before giving up.
let refreshPromise: Promise<boolean> | null = null
async function ensureSession(): Promise<boolean> {
  refreshPromise = refreshPromise || fetch(apiUrl('/api/auth/refresh'), { method: 'POST', credentials: 'include' }).then((r) => r.ok).catch(() => false).finally(() => { refreshPromise = null })
  return refreshPromise
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let response = await fetch(apiUrl(path), { ...init, credentials: 'include' })
  if (response.status === 401 && (await ensureSession())) response = await fetch(apiUrl(path), { ...init, credentials: 'include' })
  return response
}

export async function authedJson<T>(path: string, init: RequestInit = {}, fallbackMessage = 'Request failed'): Promise<T> {
  const response = await authedFetch(path, init)
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: { message?: string } }
    if (response.status === 401) throw new Error('Your session expired. Please sign in again.')
    throw new Error(body.error?.message || fallbackMessage)
  }
  const result = await response.json() as { data: T }
  return result.data
}

export async function streamAssistant(message: string, conversationId: string | undefined, onToken: (token: string) => void, onMeta: (meta: StreamResult) => void) {
  const response = await fetch(apiUrl('/api/chat'), { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken() }, body: JSON.stringify({ message, conversationId }) })
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: `Intelligence service returned HTTP ${response.status}` })) as { error?: string }
    throw new Error(error.error || 'Intelligence service failed')
  }
  if (!response.body) throw new Error('Intelligence service returned no stream')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const next = await reader.read()
    if (next.done) break
    buffer += decoder.decode(next.value, { stream: true })
    const events = buffer.split('\n\n'); buffer = events.pop() || ''
    for (const event of events) {
      const dataLine = event.split('\n').find((line) => line.startsWith('data: '))
      if (!dataLine) continue
      const data = JSON.parse(dataLine.slice(6)) as Record<string, unknown>
      if (event.startsWith('event: meta')) onMeta(data as unknown as StreamResult)
      if (event.startsWith('event: token')) onToken(String(data.token || ''))
      if (event.startsWith('event: error')) throw new Error(String(data.error || 'Model request failed'))
    }
  }
}

export function messageFromAssistant(content: string, id = `assistant-${Date.now()}`): Message {
  return { id, role: 'assistant', content, time: 'Now' }
}

export type SavedConversation = { id: string; title: string; updated_at: string }

export type SavedMessage = { role: string; content: string; created_at: string }

export type SavedConversationDetail = { id: string; title: string; messages: SavedMessage[] }

export async function getConversation(id: string): Promise<SavedConversationDetail> {
  return authedJson<SavedConversationDetail>(`/api/conversations/${encodeURIComponent(id)}/messages`, {}, 'Unable to load this conversation')
}

export async function renameConversation(id: string, title: string): Promise<SavedConversation | undefined> {
  return authedJson<SavedConversation>(`/api/conversations/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken() }, body: JSON.stringify({ title }) }, 'Unable to rename this conversation')
}

export async function deleteConversation(id: string): Promise<void> {
  const response = await authedFetch(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'x-csrf-token': csrfToken() } })
  if (!response.ok && response.status !== 204) {
    const body = await response.json().catch(() => ({})) as { error?: { message?: string } }
    throw new Error(body.error?.message || 'Unable to delete this conversation')
  }
}

export type SessionUser = { id: string; email: string; username: string | null; displayName: string; role: string }

export async function currentUser(): Promise<SessionUser> {
  return authedJson<SessionUser>('/api/auth/me', {}, 'Not signed in')
}

export async function signOut(): Promise<void> {
  const response = await fetch(apiUrl('/api/auth/logout'), { method: 'POST', credentials: 'include', headers: { 'x-csrf-token': csrfToken() } })
  if (!response.ok && response.status !== 204) throw new Error('Sign out failed. Please try again.')
}

export async function sessionStatus(): Promise<SavedConversation[]> {
  await currentUser()
  return listSavedConversations()
}

export async function listSavedConversations(): Promise<SavedConversation[]> {
  return authedJson<SavedConversation[]>('/api/conversations', {}, 'Unable to load saved conversations')
}
