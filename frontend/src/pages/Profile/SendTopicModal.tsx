import { useEffect, useState } from 'react'
import { type Chapter, type Meeting, type Topic } from '../../api/types'
import { getMeetingsByChapterId } from '../../api/meetings'
import { sendTopicToMeeting } from '../../api/topics'
import { useAuthStore } from '../../store/authStore'

interface MeetingOption {
	meeting: Meeting
	chapterName: string
}

interface SendTopicModalProps {
	topic: Topic
	chapters: Chapter[]
	// The names of the topic's personal themes, which become chapter themes on the sent copy.
	themeNames: string[]
	onClose: () => void
	onSent: () => void
}

// Lets the user pick one of their chapters' upcoming meetings and sends a copy of a
// personal topic there. The copy is independent: it's encrypted with that chapter's
// key and later edits to either topic don't affect the other.
export function SendTopicModal({ topic, chapters, themeNames, onClose, onSent }: SendTopicModalProps) {
	const timezone = useAuthStore((s) => s.timezone)
	const [options, setOptions] = useState<MeetingOption[]>([])
	const [loading, setLoading] = useState(true)
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const [sending, setSending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		Promise.allSettled(chapters.map(async chapter => {
			const meetings = await getMeetingsByChapterId(chapter.id)
			return meetings.map(meeting => ({ meeting, chapterName: chapter.name }))
		})).then(results => {
			if (cancelled) return
			const all = results.flatMap(r => r.status === 'fulfilled' ? r.value : [])
			// Past and cancelled meetings aren't useful places to send a topic.
			const upcoming = all
				.filter(o => o.meeting.status === 'SCHEDULED' || o.meeting.status === 'ACTIVE')
				.sort((a, b) => new Date(a.meeting.scheduledAt).getTime() - new Date(b.meeting.scheduledAt).getTime())
			setOptions(upcoming)
			if (results.some(r => r.status === 'rejected')) setError('Some chapters could not be loaded')
			setLoading(false)
		})
		return () => { cancelled = true }
	}, [chapters])

	const formatDate = (iso: string) =>
		new Date(iso).toLocaleString('en-US', {
			weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
			...(timezone ? { timeZone: timezone } : {}),
		})

	const handleSend = async () => {
		const option = options.find(o => o.meeting.id === selectedId)
		if (!option) return
		setSending(true)
		setError(null)
		try {
			await sendTopicToMeeting(topic, themeNames, { id: option.meeting.id, chapterId: option.meeting.chapterId })
			onSent()
		} catch {
			setError('Failed to send topic')
			setSending(false)
		}
	}

	return (
		<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
			<div className="bg-white rounded border border-warm-border p-6 max-w-md w-full" style={{ boxShadow: 'var(--shadow)' }}>
				<h3 className="font-heading text-forest-deep mb-1">Send to a meeting</h3>
				<p className="text-sm text-stone-muted mb-4">
					A copy of <span className="text-stone font-medium">{topic.title}</span> is added to the meeting for its members to see. Your own topic stays as it is.
				</p>

				{loading ? (
					<p className="text-sm text-stone-muted mb-4">Loading meetings…</p>
				) : options.length === 0 ? (
					<p className="text-sm text-stone-muted mb-4">You have no upcoming meetings.</p>
				) : (
					<ul className="max-h-64 overflow-y-auto divide-y divide-warm-border border border-warm-border rounded mb-4">
						{options.map(({ meeting, chapterName }) => (
							<li key={meeting.id}>
								<label className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-cream">
									<input
										type="radio"
										name="meeting"
										checked={selectedId === meeting.id}
										onChange={() => setSelectedId(meeting.id)}
									/>
									<span className="text-sm text-stone">
										{chapterName} <span className="text-stone-muted">— {formatDate(meeting.scheduledAt)}</span>
									</span>
								</label>
							</li>
						))}
					</ul>
				)}

				{error && <p className="text-sm text-red-600 mb-3">{error}</p>}

				<div className="flex gap-3 justify-end">
					<button
						onClick={onClose}
						className="px-4 py-2 text-sm text-stone-muted hover:text-stone transition-colors"
					>
						Cancel
					</button>
					<button
						onClick={handleSend}
						disabled={!selectedId || sending}
						className="px-4 py-2 bg-forest text-white text-sm rounded hover:bg-forest-deep transition-colors disabled:opacity-50"
					>
						{sending ? 'Sending…' : 'Send'}
					</button>
				</div>
			</div>
		</div>
	)
}
