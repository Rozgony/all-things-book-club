import { decrypt, encrypt } from '../lib/crypto'
import { getUserKey } from '../lib/keyStore'
import { getAuthHeaders } from './auth'
import type { PersonalTheme } from './types'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8080/api'

// The plaintext shape of users.themes_encrypted_blob. It lives in its own blob,
// separate from the profile blob, so editing themes and saving the profile
// can't overwrite each other.
interface ThemesContent {
	themes: PersonalTheme[]
}

async function fetchThemes(): Promise<PersonalTheme[]> {
	const headers = await getAuthHeaders()
	const res = await fetch(`${API_BASE}/users/me`, { headers })
	if (!res.ok) throw new Error('Failed to fetch themes')
	const user = await res.json()
	if (!user.themesEncryptedBlob || !user.themesNonce) return []

	const content = await decrypt<ThemesContent>(user.themesEncryptedBlob, user.themesNonce, getUserKey())
	return content.themes ?? []
}

async function saveThemes(themes: PersonalTheme[]): Promise<void> {
	const headers = await getAuthHeaders()
	const content: ThemesContent = { themes }
	const { encryptedBlob, nonce } = await encrypt(content, getUserKey())
	const res = await fetch(`${API_BASE}/users/me/themes`, {
		method: 'PATCH',
		headers,
		body: JSON.stringify({ encryptedBlob, nonce }),
	})
	if (!res.ok) throw new Error('Failed to save themes')
}

export async function getPersonalThemes(): Promise<PersonalTheme[]> {
	const themes = await fetchThemes()
	return themes.sort((a, b) => a.name.localeCompare(b.name))
}

// Returns the theme for each name, creating the ones that don't exist yet.
// Names are matched ignoring case so the list stays standardized ("Sci-Fi" and
// "sci-fi" are one theme). The list is re-read just before writing so a stale
// tab can't overwrite themes added elsewhere.
export async function ensurePersonalThemes(names: string[]): Promise<PersonalTheme[]> {
	const themes = await fetchThemes()
	const byName = new Map(themes.map(t => [t.name.toLowerCase(), t]))

	let added = false
	const result = names.map(raw => {
		const name = raw.trim()
		let theme = byName.get(name.toLowerCase())
		if (!theme) {
			theme = { id: crypto.randomUUID(), name }
			byName.set(name.toLowerCase(), theme)
			themes.push(theme)
			added = true
		}
		return theme
	})

	if (added) await saveThemes(themes)
	return result
}
