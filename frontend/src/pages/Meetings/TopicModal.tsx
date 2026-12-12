import { useState } from 'react'
import { type Topic, type Theme } from '../../api/types'
import { type TopicFormData } from './TopicForm'
import { ThemeTagInput, type SelectedTheme } from './ThemeTagInput'

interface TopicModalProps {
	topic: Topic | null
	chapterThemes?: Theme[]
	onMarkDiscussed: (topic: Topic) => void
	onSkip: (topic: Topic) => void
	onSave?: (topicId: string, data: TopicFormData) => Promise<boolean>
	onClose?: () => void
	readOnly?: boolean
	isAbsolute?: boolean
	// Who submitted the topic, shown under the title.
	submittedBy?: string
}

type EditableField = 'title' | 'themes'

const inputClass = 'w-full px-3 py-2 border border-warm-border rounded bg-cream/40 text-stone text-sm focus:outline-none focus:ring-2 focus:ring-terracotta focus:border-terracotta'

function PencilButton({ label, onClick }: { label: string; onClick: () => void }) {
	return (
		<button
			onClick={onClick}
			aria-label={label}
			title={label}
			className="text-xs text-stone-muted hover:text-stone transition-colors px-1"
		>
			<span className="inline-block rotate-90">✏️</span>
		</button>
	)
}

function EditActions({ saving, disabled, onSave, onCancel }: { saving: boolean; disabled: boolean; onSave: () => void; onCancel: () => void }) {
	return (
		<div className="flex justify-end gap-2">
			<button onClick={onCancel} className="px-3 py-1.5 text-sm text-stone-muted hover:text-stone transition-colors">
				Cancel
			</button>
			<button
				onClick={onSave}
				disabled={disabled || saving}
				className="px-3 py-1.5 text-sm bg-forest text-white rounded hover:bg-forest-deep transition-colors disabled:opacity-50"
			>
				{saving ? 'Saving…' : 'Save'}
			</button>
		</div>
	)
}

export function TopicModal({ topic, chapterThemes = [], onMarkDiscussed, onSkip, onSave, onClose, readOnly, isAbsolute, submittedBy }: TopicModalProps) {
	const [editingField, setEditingField] = useState<EditableField | null>(null)
	const [draftTitle, setDraftTitle] = useState('')
	const [draftUrl, setDraftUrl] = useState('')
	const [draftNotes, setDraftNotes] = useState(topic?.description ?? '')
	const [draftThemes, setDraftThemes] = useState<SelectedTheme[]>([])
	const [saving, setSaving] = useState(false)
	const [notesError, setNotesError] = useState<string | null>(null)

	if (!topic) return null
	const position = isAbsolute ? 'absolute' : 'fixed'
	const canEdit = !readOnly && !!onSave

	// Keep the id even when the theme isn't in chapterThemes, so saving one field
	// never unlinks a theme just because its name couldn't be resolved.
	const currentThemes: SelectedTheme[] = (topic.themeIds || []).map(themeId => ({
		id: themeId,
		name: chapterThemes.find(t => t.id === themeId)?.name || '',
	}))

	const startEditing = (field: EditableField) => {
		setDraftTitle(topic.title)
		setDraftUrl(topic.url ?? '')
		setDraftThemes(currentThemes.filter(t => t.name))
		setEditingField(field)
	}

	const saveField = async (data: TopicFormData) => {
		if (!onSave) return
		setSaving(true)
		const saved = await onSave(topic.id, data)
		setSaving(false)
		if (saved) setEditingField(null)
	}

	// Each field saves the whole topic, carrying the other fields over unchanged.
	const handleSaveTitle = () => saveField({
		title: draftTitle.trim(),
		url: draftUrl.trim(),
		description: topic.description ?? '',
		themes: currentThemes,
	})

	const handleSaveThemes = () => saveField({
		title: topic.title,
		url: topic.url ?? '',
		description: topic.description ?? '',
		themes: draftThemes,
	})

	// Saves any notes change first, so Mark Discussed / Skip never act on stale notes.
	// If the save fails, the action is skipped and the modal stays open.
	const handleAction = async (action: (topic: Topic) => void) => {
		const notes = draftNotes.trim()
		if (!onSave || notes === (topic.description ?? '')) {
			action(topic)
			return
		}
		setSaving(true)
		setNotesError(null)
		const saved = await onSave(topic.id, {
			title: topic.title,
			url: topic.url ?? '',
			description: notes,
			themes: currentThemes,
		})
		setSaving(false)
		if (!saved) {
			setNotesError("Couldn't save notes. Try again.")
			return
		}
		action({ ...topic, description: notes || null })
	}

	const cancelEditing = () => setEditingField(null)

	return (
		<div className={`${position} inset-0 bg-black/40 flex items-center justify-center rounded z-50 p-4`}>
			<div className="bg-white rounded border border-warm-border p-6 w-full text-center" style={{ boxShadow: 'var(--shadow)', width: '375px', maxWidth: '100%' }}>
				<p className="text-xs font-semibold text-stone-muted uppercase tracking-wider mb-2">Selected Topic</p>

				{editingField === 'title' ? (
					<div className="flex flex-col gap-2 text-left mb-4">
						<input
							type="text"
							maxLength={48}
							value={draftTitle}
							onChange={e => setDraftTitle(e.target.value)}
							placeholder="Title"
							className={inputClass}
						/>
						<input
							type="url"
							value={draftUrl}
							onChange={e => setDraftUrl(e.target.value)}
							placeholder="Link (optional)"
							className={inputClass}
						/>
						<EditActions saving={saving} disabled={!draftTitle.trim()} onSave={handleSaveTitle} onCancel={cancelEditing} />
					</div>
				) : (
					<div className="flex items-center justify-center gap-2 mb-3">
						<h2 className="font-heading text-forest-deep text-2xl">{
							topic.url ? (<a className="text-terracotta hover:text-terracotta-dark underline text-sm break-all" href={topic.url}>{topic.title}</a>) : (topic.title)
						}</h2>
						{canEdit && <PencilButton label="Edit title" onClick={() => startEditing('title')} />}
					</div>
				)}

				{submittedBy && <p className="text-xs text-stone-muted mb-3">Submitted by {submittedBy}</p>}

				{editingField === 'themes' ? (
					<div className="flex flex-col gap-2 text-left mb-4">
						<ThemeTagInput
							chapterThemes={chapterThemes}
							selectedThemes={draftThemes}
							onChange={setDraftThemes}
							placeholder="Add at least one theme"
						/>
						<EditActions saving={saving} disabled={draftThemes.length === 0} onSave={handleSaveThemes} onCancel={cancelEditing} />
					</div>
				) : (
					<div className="flex flex-wrap gap-1 justify-center items-center mb-4">
						{currentThemes.map(theme => theme.name && (
							<span key={theme.id} className="text-sm text-terracotta">
								#{theme.name}
							</span>
						))}
						{canEdit && <PencilButton label="Edit themes" onClick={() => startEditing('themes')} />}
					</div>
				)}

				{(canEdit || topic.description) && (
					<div className="text-left mb-4">
						<p className="text-xs font-semibold text-stone-muted uppercase tracking-wider mb-1">Notes</p>
						{canEdit ? (
							<textarea
								value={draftNotes}
								onChange={e => setDraftNotes(e.target.value)}
								maxLength={600}
								rows={4}
								placeholder="Notes from the discussion…"
								className={`${inputClass} resize-y`}
							/>
						) : (
							<div className="text-sm text-stone-muted whitespace-pre-wrap">{topic.description}</div>
						)}
					</div>
				)}

				{notesError && <p className="text-sm text-red-600 mb-3">{notesError}</p>}

				{readOnly ? (
					<button
						onClick={onClose}
						className="w-full px-4 py-2.5 border border-warm-border text-stone-muted rounded hover:bg-cream transition-colors"
					>
						Close
					</button>
				) : (
					<div className="flex gap-3 justify-center">
						<button
							onClick={() => handleAction(onMarkDiscussed)}
							disabled={saving}
							className="flex-1 px-4 py-2.5 bg-terracotta text-white rounded hover:bg-terracotta-dark transition-colors disabled:opacity-50"
						>
							Mark Discussed
						</button>
						<button
							onClick={() => handleAction(onSkip)}
							disabled={saving}
							className="flex-1 px-4 py-2.5 border border-warm-border text-stone-muted rounded hover:bg-cream transition-colors disabled:opacity-50"
						>
							Skip
						</button>
					</div>
				)}
			</div>
		</div>
	)
}
