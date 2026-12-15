import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { getPersonalThemes, ensurePersonalThemes } from '../personalThemes'
import { encrypt, decrypt, generateChapterKey } from '../../lib/crypto'

const keys = vi.hoisted(() => ({ user: null as CryptoKey | null }))

vi.mock('../auth', () => ({
  getAuthHeaders: async () => ({ Authorization: 'Bearer test', 'Content-Type': 'application/json' }),
}))

vi.mock('../../lib/keyStore', () => ({
  getUserKey: () => keys.user,
}))

interface Theme { id: string; name: string }

const fetchMock = vi.fn()
let storedThemes: { themesEncryptedBlob: string; themesNonce: string } | null

beforeAll(async () => {
  keys.user = await generateChapterKey()
})

async function store(themes: Theme[]) {
  const { encryptedBlob, nonce } = await encrypt({ themes }, keys.user!)
  storedThemes = { themesEncryptedBlob: encryptedBlob, themesNonce: nonce }
}

async function lastSavedThemes(): Promise<Theme[]> {
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!
  const body = JSON.parse(patch[1].body)
  const content = await decrypt<{ themes: Theme[] }>(body.encryptedBlob, body.nonce, keys.user!)
  return content.themes
}

describe('personal themes', () => {
  beforeEach(() => {
    storedThemes = null
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return { ok: true, json: async () => ({}) }
      return { ok: true, json: async () => ({ id: 'u1', ...(storedThemes ?? {}) }) }
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  describe('getPersonalThemes', () => {
    it('returns an empty list when the user has no themes yet', async () => {
      expect(await getPersonalThemes()).toEqual([])
    })

    it('decrypts the list with the user key and sorts it by name', async () => {
      await store([{ id: 'b', name: 'Memoir' }, { id: 'a', name: 'Fantasy' }])
      expect(await getPersonalThemes()).toEqual([{ id: 'a', name: 'Fantasy' }, { id: 'b', name: 'Memoir' }])
    })

    it('fails if the list was encrypted with a different key', async () => {
      const otherKey = await generateChapterKey()
      const { encryptedBlob, nonce } = await encrypt({ themes: [{ id: 'a', name: 'Fantasy' }] }, otherKey)
      storedThemes = { themesEncryptedBlob: encryptedBlob, themesNonce: nonce }
      await expect(getPersonalThemes()).rejects.toThrow()
    })
  })

  describe('ensurePersonalThemes', () => {
    it('creates themes that do not exist and saves the list encrypted with the user key', async () => {
      const result = await ensurePersonalThemes(['Fantasy', 'Memoir'])

      expect(result.map(t => t.name)).toEqual(['Fantasy', 'Memoir'])
      expect(new Set(result.map(t => t.id)).size).toBe(2)

      const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!
      expect(patch[0]).toMatch(/\/users\/me\/themes$/)
      expect(await lastSavedThemes()).toEqual(result)
    })

    it('reuses an existing theme, matching names ignoring case, and does not save when nothing is new', async () => {
      await store([{ id: 'a', name: 'Sci-Fi' }])

      const result = await ensurePersonalThemes(['sci-fi'])

      expect(result).toEqual([{ id: 'a', name: 'Sci-Fi' }])
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
    })

    it('keeps the existing themes when adding a new one', async () => {
      await store([{ id: 'a', name: 'Sci-Fi' }])

      await ensurePersonalThemes(['Sci-Fi', 'Memoir'])

      const saved = await lastSavedThemes()
      expect(saved.map(t => t.name)).toEqual(['Sci-Fi', 'Memoir'])
      expect(saved[0].id).toBe('a')
    })

    it('trims names and creates a theme only once when a name repeats with different case', async () => {
      const result = await ensurePersonalThemes(['  Memoir ', 'memoir'])

      expect(result[0].name).toBe('Memoir')
      expect(result[1].id).toBe(result[0].id)
      expect(await lastSavedThemes()).toHaveLength(1)
    })

    it('re-reads the saved list before writing so themes added elsewhere are not overwritten', async () => {
      await store([{ id: 'a', name: 'Added in another tab' }])

      await ensurePersonalThemes(['Memoir'])

      const saved = await lastSavedThemes()
      expect(saved.map(t => t.name)).toEqual(['Added in another tab', 'Memoir'])
      // The GET happened before the PATCH.
      const methods = fetchMock.mock.calls.map(([, init]) => init?.method ?? 'GET')
      expect(methods.indexOf('GET')).toBeLessThan(methods.indexOf('PATCH'))
    })

    it('throws when saving fails', async () => {
      fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
        init?.method === 'PATCH' ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ id: 'u1' }) }
      )
      await expect(ensurePersonalThemes(['Memoir'])).rejects.toThrow('Failed to save themes')
    })
  })
})
