import { encrypt, decrypt } from '../lib/crypto'
import { getChapterKey, getUserKey } from '../lib/keyStore'
import { getAuthHeaders } from './auth'
import { getThemesByChapterId, linkThemeToTopic } from './themes'
import { type Topic, type TopicStatus } from './types'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8080/api'

// The plaintext shape of a topic's encrypted blob. `themeIds` is only used by
// personal topics, whose themes come from the user's personal theme list
// (a personal topic has no chapter, so it can't link chapter themes).
interface TopicContent {
	title: string
	description?: string
	url?: string
	createdAt: string
	themeIds?: string[]
}

// Creates a topic inside a meeting, encrypted with the chapter key. WHEEL topics
// appear on the spin wheel; DISCUSSION topics are the meeting's running discussion list.
export async function createTopic(
	chapterID: string,
	meetingId: string,
	title: string,
	description?: string,
	url?: string,
	type: 'WHEEL' | 'DISCUSSION' = 'WHEEL'
): Promise<Topic> {
	const headers = await getAuthHeaders()
	const chapterKey = getChapterKey(chapterID)

	const createdAt = new Date().toISOString()
	const { encryptedBlob, nonce } = await encrypt(
		{ title, description, url, createdAt },
		chapterKey
	)
	const res = await fetch(`${API_BASE}/topics`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ type, meetingId, encryptedBlob, nonce })
	})

	if (!res.ok) throw new Error('Failed to create topic')
	const response = await res.json()
	return {
		id: response.id,
		type: response.type,
		title,
		url,
		description: description || '',
		createdAt,
		status: response.status,
		chapterId: response.chapterId,
		meetingId: response.meetingId,
		ownerId: response.ownerId,
	} as Topic
}

export async function updateTopicStatus(id: string, topic: Topic, status: TopicStatus): Promise<Topic> {
	const headers = await getAuthHeaders()
	const res = await fetch(`${API_BASE}/topics/${id}`, {
		method: 'PATCH',
		headers,
		body: JSON.stringify({ status })
	})
	if (!res.ok) throw new Error('Failed to update topic')

	return {
		...topic,
		id,
		status,
	} as Topic
}

export async function updateTopicContent(id: string, chapterId: string, createdAt: string, title: string, description?: string, url?: string): Promise<Topic> {
	const headers = await getAuthHeaders()
	const chapterKey = getChapterKey(chapterId)
	if (!chapterKey) throw new Error('Chapter key not available for encryption')

	const { encryptedBlob, nonce } = await encrypt({ title, description, url, createdAt }, chapterKey)

	const res = await fetch(`${API_BASE}/topics/${id}`, {
		method: 'PATCH',
		headers,
		body: JSON.stringify({ encryptedBlob, nonce })
	})
	if (!res.ok) throw new Error('Failed to update topic')

	return { id, title, description: description ?? null, createdAt } as unknown as Topic
}

export async function deleteTopic(id: string): Promise<void> {
	const headers = await getAuthHeaders()
	const res = await fetch(`${API_BASE}/topics/${id}`, {
		method: 'DELETE',
		headers
	})
	if (!res.ok) throw new Error('Failed to delete topic')
}

// ─── Personal topics ─────────────────────────────────────────────────────────
// A user's own topic ideas. They belong to no chapter or meeting and are
// encrypted with the user's userKey, so no one else (including other members
// of the user's chapters) can read them.

export interface PersonalTopicData {
	title: string
	description?: string
	url?: string
	themeIds: string[]
}

function toPersonalTopic(id: string, ownerId: string | null, content: TopicContent): Topic {
	return {
		id,
		type: 'PERSONAL',
		chapterId: null,
		ownerId,
		status: 'PENDING',
		title: content.title,
		description: content.description || null,
		url: content.url || undefined,
		createdAt: content.createdAt,
		themeIds: content.themeIds ?? [],
	}
}

export async function getPersonalTopics(): Promise<Topic[]> {
	const headers = await getAuthHeaders()
	const res = await fetch(`${API_BASE}/topics/mine`, { headers })
	if (!res.ok) throw new Error('Failed to fetch your topics')
	const topics: { id: string; ownerId: string | null; encryptedBlob: string; nonce: string }[] = await res.json()

	const userKey = getUserKey()
	const decrypted = await Promise.all(topics.map(async topic => {
		const content = await decrypt<TopicContent>(topic.encryptedBlob, topic.nonce, userKey)
		return toPersonalTopic(topic.id, topic.ownerId, content)
	}))

	// createdAt lives inside the encrypted blob, so ordering (newest first) happens here.
	return decrypted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

export async function createPersonalTopic(data: PersonalTopicData): Promise<Topic> {
	const headers = await getAuthHeaders()

	const createdAt = new Date().toISOString()
	const content: TopicContent = { title: data.title, description: data.description, url: data.url, createdAt, themeIds: data.themeIds }
	const { encryptedBlob, nonce } = await encrypt(content, getUserKey())

	const res = await fetch(`${API_BASE}/topics`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ type: 'PERSONAL', encryptedBlob, nonce })
	})
	if (!res.ok) throw new Error('Failed to create topic')
	const response = await res.json()
	return toPersonalTopic(response.id, response.ownerId, content)
}

export async function updatePersonalTopic(topic: Topic, data: PersonalTopicData): Promise<Topic> {
	const headers = await getAuthHeaders()

	const content: TopicContent = { title: data.title, description: data.description, url: data.url, createdAt: topic.createdAt, themeIds: data.themeIds }
	const { encryptedBlob, nonce } = await encrypt(content, getUserKey())

	const res = await fetch(`${API_BASE}/topics/${topic.id}`, {
		method: 'PATCH',
		headers,
		body: JSON.stringify({ encryptedBlob, nonce })
	})
	if (!res.ok) throw new Error('Failed to update topic')
	return toPersonalTopic(topic.id, topic.ownerId, content)
}

// Sends a personal topic to a meeting by creating a brand-new topic there,
// encrypted with that chapter's key. The new topic is independent of the personal
// one: later edits to either don't affect the other. The personal themes (passed
// by name, resolved by the caller from the user's theme list) become chapter
// themes — matched to an existing chapter theme by name, or created if the
// chapter has none.
export async function sendTopicToMeeting(topic: Topic, themeNames: string[], meeting: { id: string; chapterId: string }): Promise<Topic> {
	const created = await createTopic(meeting.chapterId, meeting.id, topic.title, topic.description ?? undefined, topic.url)

	try {
		const chapterThemes = await getThemesByChapterId(meeting.chapterId)
		const themeIds: string[] = []
		for (const name of themeNames) {
			const existing = chapterThemes.find(t => t.name.toLowerCase() === name.toLowerCase())
			const { themeId } = await linkThemeToTopic(created.id, meeting.chapterId, existing ? { id: existing.id, name: existing.name } : { name })
			themeIds.push(themeId)
		}
		return { ...created, themeIds }
	} catch (err) {
		// Don't leave a half-built topic in the meeting; the personal topic is untouched.
		await deleteTopic(created.id).catch(() => {})
		throw err
	}
}
