import { useState } from 'react'
import { TopicForm, type TopicFormData } from './TopicForm'
import { TopicCard } from './TopicCard'
import { type Topic, type Theme } from '../../api/types'

interface DiscussionTopicsProps {
	topics: Topic[]
	chapterThemes: Theme[]
	// Who submitted a topic. Returns undefined while member names are still loading.
	submittedBy: (topic: Topic) => string | undefined
	adding: boolean
	saving: boolean
	addError: string | null
	onAdd: (data: TopicFormData) => Promise<void>
	// Resolves to whether the change was saved, so the edit form only closes on success.
	onSave: (topicId: string, data: TopicFormData) => Promise<boolean>
	onDelete: (topicId: string) => void
}

// The meeting's running discussion list. Uses the same form and card as wheel
// topics, but these never appear on the wheel, and any member can edit or remove them.
export function DiscussionTopics({ topics, chapterThemes, submittedBy, adding, saving, addError, onAdd, onSave, onDelete }: DiscussionTopicsProps) {
	const [editingId, setEditingId] = useState<string | null>(null)

	const handleSave = async (topicId: string, data: TopicFormData) => {
		if (await onSave(topicId, data)) setEditingId(null)
	}

	return (
		<div className="bg-white rounded border border-warm-border p-6" style={{ boxShadow: 'var(--shadow)' }}>
			<h3 className="font-heading text-forest-deep mb-8">Discussion Topics</h3>
			<TopicForm
				chapterThemes={chapterThemes}
				submitLabel="Add"
				pendingLabel="Adding…"
				submitting={adding}
				onSubmit={onAdd}
			/>
			{addError && <p className="text-sm text-red-600 mb-3">{addError}</p>}

			{topics.length > 0 ? (
				<ul className="divide-y divide-warm-border">
					{topics.map(topic => (
						<li key={topic.id} className="py-3">
							{editingId === topic.id ? (
								<TopicForm
									chapterThemes={chapterThemes}
									initialTitle={topic.title}
									initialUrl={topic.url}
									initialDescription={topic.description || ''}
									initialThemes={(topic.themeIds || []).map(themeId => {
										const theme = chapterThemes.find(t => t.id === themeId)
										return { id: themeId, name: theme?.name || '' }
									}).filter(t => t.name)}
									submitLabel="Save"
									pendingLabel="Saving…"
									submitting={saving}
									onSubmit={data => handleSave(topic.id, data)}
									onCancel={() => setEditingId(null)}
								/>
							) : (
								<TopicCard
									topic={topic}
									chapterThemes={chapterThemes}
									submittedBy={submittedBy(topic)}
									onEdit={() => setEditingId(topic.id)}
									onDelete={onDelete}
								/>
							)}
						</li>
					))}
				</ul>
			) : (
				<p className="text-stone-muted text-sm">No discussion topics yet.</p>
			)}
		</div>
	)
}
