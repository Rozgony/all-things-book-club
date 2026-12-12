import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { createPersonalTopic, getPersonalTopics, updatePersonalTopic, sendTopicToMeeting } from '../topics'
import { encrypt, decrypt, generateChapterKey } from '../../lib/crypto'
import type { Topic } from '../types'

const keys = vi.hoisted(() => ({ user: null as CryptoKey | null, chapter: null as CryptoKey | null }))

vi.mock('../auth', () => ({
  getAuthHeaders: async () => ({ Authorization: 'Bearer test', 'Content-Type': 'application/json' }),
}))

vi.mock('../../lib/keyStore', () => ({
  getUserKey: () => keys.user,
  getChapterKey: () => keys.chapter,
}))

const fetchMock = vi.fn()

beforeAll(async () => {
  keys.user = await generateChapterKey()
  keys.chapter = await generateChapterKey()
})

type Call = { url: string; method: string; body: Record<string, unknown> | null }

function calls(): Call[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: url as string,
    method: (init?.method as string) ?? 'GET',
    body: init?.body ? JSON.parse(init.body as string) : null,
  }))
}

const json = (data: unknown) => ({ ok: true, json: async () => data })
const failure = { ok: false, json: async () => ({}) }

describe('personal topics', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('encrypts a new personal topic with the user key — not a chapter key — and sends no chapter or meeting', async () => {
    fetchMock.mockResolvedValue(json({ id: 'p1', ownerId: 'u1', type: 'PERSONAL' }))

    const topic = await createPersonalTopic({ title: 'Dune', description: 'Epic', url: 'https://example.com', themeIds: ['th1'] })

    const [post] = calls()
    expect(post.method).toBe('POST')
    expect(post.url).toMatch(/\/topics$/)
    expect(post.body).toEqual({ type: 'PERSONAL', encryptedBlob: expect.any(String), nonce: expect.any(String) })
    expect(post.body).not.toHaveProperty('meetingId')
    expect(post.body).not.toHaveProperty('chapterId')

    const { encryptedBlob, nonce } = post.body as { encryptedBlob: string; nonce: string }
    const content = await decrypt<Record<string, unknown>>(encryptedBlob, nonce, keys.user!)
    expect(content).toMatchObject({ title: 'Dune', description: 'Epic', url: 'https://example.com', themeIds: ['th1'] })
    // The chapter key must not be able to read it.
    await expect(decrypt(encryptedBlob, nonce, keys.chapter!)).rejects.toThrow()

    expect(topic).toMatchObject({ id: 'p1', type: 'PERSONAL', chapterId: null, ownerId: 'u1', title: 'Dune', themeIds: ['th1'] })
  })

  it('loads personal topics, decrypting each with the user key, newest first', async () => {
    const older = await encrypt({ title: 'Older', createdAt: '2026-01-01T00:00:00.000Z', themeIds: ['th1'] }, keys.user!)
    const newer = await encrypt({ title: 'Newer', createdAt: '2026-02-01T00:00:00.000Z' }, keys.user!)
    fetchMock.mockResolvedValue(json([
      { id: 'p1', ownerId: 'u1', ...older },
      { id: 'p2', ownerId: 'u1', ...newer },
    ]))

    const topics = await getPersonalTopics()

    expect(topics.map(t => t.title)).toEqual(['Newer', 'Older'])
    expect(topics[1].themeIds).toEqual(['th1'])
    expect(topics[0].themeIds).toEqual([])
    expect(calls()[0].url).toMatch(/\/topics\/mine$/)
  })

  it('updates a personal topic with the user key, keeping its original createdAt', async () => {
    fetchMock.mockResolvedValue(json({}))
    const topic = { id: 'p1', ownerId: 'u1', createdAt: '2026-01-01T00:00:00.000Z' } as Topic

    await updatePersonalTopic(topic, { title: 'Dune II', themeIds: ['th2'] })

    const [patch] = calls()
    expect(patch.method).toBe('PATCH')
    expect(patch.url).toMatch(/\/topics\/p1$/)
    const { encryptedBlob, nonce } = patch.body as { encryptedBlob: string; nonce: string }
    const content = await decrypt<Record<string, unknown>>(encryptedBlob, nonce, keys.user!)
    expect(content).toMatchObject({ title: 'Dune II', createdAt: '2026-01-01T00:00:00.000Z', themeIds: ['th2'] })
  })
})

describe('sendTopicToMeeting', () => {
  const personal = { id: 'p1', title: 'Dune', description: 'Epic', url: 'https://example.com' } as Topic
  const meeting = { id: 'm2', chapterId: 'c2' }

  // Routes the requests the send flow makes: create topic, list chapter themes, link a theme.
  async function routeSend(opts: { chapterThemeNames?: string[]; failLink?: boolean } = {}) {
    const chapterThemes = await Promise.all((opts.chapterThemeNames ?? []).map(async (name, i) => ({
      id: `ct${i}`, chapterId: 'c2', ...(await encrypt({ name, createdAt: `2026-01-0${i + 1}T00:00:00.000Z` }, keys.chapter!)),
    })))
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'POST' && url.endsWith('/topics')) return json({ id: 'new1', type: 'WHEEL', status: 'PENDING', chapterId: 'c2', meetingId: 'm2', ownerId: 'u1' })
      if (method === 'GET' && url.endsWith('/chapters/c2/themes')) return json(chapterThemes)
      if (method === 'POST' && url.endsWith('/topics/new1/themes')) {
        if (opts.failLink) return failure
        const body = JSON.parse(init!.body as string)
        return json({ themeId: body.themeId ?? `created-${calls().filter(c => c.url.endsWith('/themes') && c.method === 'POST').length}` })
      }
      if (method === 'DELETE') return { ok: true, json: async () => ({}) }
      return failure
    })
  }

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('creates a new WHEEL topic in the meeting, encrypted with the chapter key', async () => {
    await routeSend()

    const sent = await sendTopicToMeeting(personal, [], meeting)

    const create = calls().find(c => c.method === 'POST' && c.url.endsWith('/topics'))!
    expect(create.body).toMatchObject({ type: 'WHEEL', meetingId: 'm2' })
    const { encryptedBlob, nonce } = create.body as { encryptedBlob: string; nonce: string }
    const content = await decrypt<Record<string, unknown>>(encryptedBlob, nonce, keys.chapter!)
    expect(content).toMatchObject({ title: 'Dune', description: 'Epic', url: 'https://example.com' })
    // The user key must not be what protects a shared topic.
    await expect(decrypt(encryptedBlob, nonce, keys.user!)).rejects.toThrow()
    expect(sent).toMatchObject({ id: 'new1', type: 'WHEEL', title: 'Dune' })
  })

  it('links a matching chapter theme by id (ignoring case) and creates the ones the chapter lacks', async () => {
    await routeSend({ chapterThemeNames: ['Sci-Fi'] })

    const sent = await sendTopicToMeeting(personal, ['sci-fi', 'Memoir'], meeting)

    const links = calls().filter(c => c.method === 'POST' && c.url.endsWith('/topics/new1/themes'))
    expect(links).toHaveLength(2)
    expect(links[0].body).toEqual({ themeId: 'ct0' })
    // The missing theme is created in the chapter, with its name encrypted by the chapter key.
    const { encryptedBlob, nonce } = links[1].body as { encryptedBlob: string; nonce: string }
    expect(await decrypt(encryptedBlob, nonce, keys.chapter!)).toMatchObject({ name: 'Memoir' })
    expect(sent.themeIds).toHaveLength(2)
    expect(sent.themeIds![0]).toBe('ct0')
  })

  it('removes the half-built topic and rethrows when linking a theme fails', async () => {
    await routeSend({ failLink: true })

    await expect(sendTopicToMeeting(personal, ['Memoir'], meeting)).rejects.toThrow('Failed to link theme')

    const deletion = calls().find(c => c.method === 'DELETE')
    expect(deletion?.url).toMatch(/\/topics\/new1$/)
  })

  it('does not touch the personal topic', async () => {
    await routeSend()

    await sendTopicToMeeting(personal, [], meeting)

    expect(calls().some(c => c.url.includes('/topics/p1'))).toBe(false)
  })
})
