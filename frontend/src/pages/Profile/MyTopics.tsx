import { useEffect, useState } from 'react'
import { TopicForm, type TopicFormData } from '../Meetings/TopicForm'
import { TopicCard } from '../Meetings/TopicCard'
import { SendTopicModal } from './SendTopicModal'
import { type SelectedTheme } from '../Meetings/ThemeTagInput'
import { createPersonalTopic, deleteTopic, getPersonalTopics, updatePersonalTopic } from '../../api/topics'
import { ensurePersonalThemes, getPersonalThemes } from '../../api/personalThemes'
import { type Chapter, type PersonalTheme, type Theme, type Topic } from '../../api/types'

interface MyTopicsProps {
	chapters: Chapter[]
	// Sending needs each chapter's key, which is loaded along with the chapters.
	chaptersLoading: boolean
}

// A user's own topic ideas. They're private, encrypted with the user's key, and not
// tied to any chapter until sent to a meeting. They use the same form and card as
// meeting topics; the only difference is that themes come from the user's personal
// theme list instead of a chapter's.
export function MyTopics({ chapters, chaptersLoading }: MyTopicsProps) {
	const [topics, setTopics] = useState<Topic[]>([])
	const [themes, setThemes] = useState<PersonalTheme[]>([])
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [adding, setAdding] = useState(false)
	const [saving, setSaving] = useState(false)
	const [editingId, setEditingId] = useState<string | null>(null)
	const [sending, setSending] = useState<Topic | null>(null)

	useEffect(() => {
		Promise.all([getPersonalTopics(), getPersonalThemes()])
			.then(([loadedTopics, loadedThemes]) => {
				setTopics(loadedTopics)
				setThemes(loadedThemes)
			})
			.catch(() => setError('Failed to load your topics'))
			.finally(() => setLoading(false))
	}, [])

	// TopicForm and TopicCard take chapter-shaped themes; personal themes fit the same shape.
	const themeOptions: Theme[] = themes.map(t => ({ id: t.id, chapterId: '', name: t.name, createdAt: '' }))

	const themeNamesFor = (topic: Topic) =>
		(topic.themeIds ?? []).map(id => themes.find(t => t.id === id)?.name).filter((n): n is string => !!n)

	// Finds or creates a personal theme for each selection, so names stay standardized,
	// and returns their ids for the topic to store.
	const resolveThemeIds = async (selected: SelectedTheme[]): Promise<string[]> => {
		const ensured = await ensurePersonalThemes(selected.map(t => t.name))
		setThemes(prev => {
			const known = new Set(prev.map(t => t.id))
			return [...prev, ...ensured.filter(t => !known.has(t.id))]
		})
		return ensured.map(t => t.id)
	}

	const handleAdd = async (data: TopicFormData) => {
		setAdding(true)
		setError(null)
		try {
			const themeIds = await resolveThemeIds(data.themes)
			const topic = await createPersonalTopic({
				title: data.title,
				description: data.description || undefined,
				url: data.url || undefined,
				themeIds,
			})
			setTopics(prev => [topic, ...prev])
		} catch {
			setError('Failed to add topic')
		} finally {
			setAdding(false)
		}
	}

	const handleSave = async (topic: Topic, data: TopicFormData) => {
		setSaving(true)
		setError(null)
		try {
			const themeIds = await resolveThemeIds(data.themes)
			const updated = await updatePersonalTopic(topic, {
				title: data.title,
				description: data.description || undefined,
				url: data.url || undefined,
				themeIds,
			})
			setTopics(prev => prev.map(t => t.id === topic.id ? updated : t))
			setEditingId(null)
		} catch {
			setError('Failed to save topic')
		} finally {
			setSaving(false)
		}
	}

	const handleDelete = async (topicId: string) => {
		setError(null)
		try {
			await deleteTopic(topicId)
			setTopics(prev => prev.filter(t => t.id !== topicId))
		} catch {
			setError('Failed to remove topic')
		}
	}

	return (
		<div className="max-w-2xl mx-auto mt-8 p-8 bg-white rounded border border-warm-border" style={{ boxShadow: 'var(--shadow)' }}>
			<h2 className="font-heading text-forest-deep mb-1">My Topics</h2>
			<p className="text-sm text-stone-muted mb-6">
				Ideas only you can see. Send one to a meeting when you're ready to share it.
			</p>

			<TopicForm
				chapterThemes={themeOptions}
				submitLabel="Add"
				pendingLabel="Adding…"
				submitting={adding}
				onSubmit={handleAdd}
			/>

			{error && <p className="mb-4 text-sm text-red-600">{error}</p>}

			{loading ? (
				<p className="text-stone-muted">Loading your topics…</p>
			) : topics.length === 0 ? (
				<p className="text-stone-muted text-sm">You haven't saved any topics yet.</p>
			) : (
				<ul className="divide-y divide-warm-border">
					{topics.map(topic => (
						<li key={topic.id} className="py-3">
							{editingId === topic.id ? (
								<TopicForm
									chapterThemes={themeOptions}
									initialTitle={topic.title}
									initialUrl={topic.url}
									initialDescription={topic.description || ''}
									initialThemes={(topic.themeIds || []).map(themeId => ({
										id: themeId,
										name: themes.find(t => t.id === themeId)?.name || '',
									})).filter(t => t.name)}
									submitLabel="Save"
									pendingLabel="Saving…"
									submitting={saving}
									onSubmit={data => handleSave(topic, data)}
									onCancel={() => setEditingId(null)}
								/>
							) : (
								<TopicCard
									topic={topic}
									chapterThemes={themeOptions}
									onEdit={() => setEditingId(topic.id)}
									onDelete={handleDelete}
									onSend={chaptersLoading ? undefined : setSending}
								/>
							)}
						</li>
					))}
				</ul>
			)}

			{sending && (
				<SendTopicModal
					topic={sending}
					chapters={chapters}
					themeNames={themeNamesFor(sending)}
					onClose={() => setSending(null)}
					onSent={() => setSending(null)}
				/>
			)}
		</div>
	)
}
