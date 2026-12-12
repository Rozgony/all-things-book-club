import { useEffect, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { Nav } from '../../components/Nav'
import { ChapterHeader } from './ChapterHeader'
import { MeetingsList } from './MeetingsList'
import { MemberNameModal } from '../../components/MemberNameModal'
import { getChapterAndSetKey, updateChapter, deleteChapter, leaveChapter } from '../../api/chapters'
import { getMeetingsByChapterId } from '../../api/meetings'
import { updateMemberName, makeMemberAdmin, removeMemberAdmin, removeMemberFromChapter } from '../../api/members'
import { type Chapter, type Meeting } from '../../api/types'
import { LoadingSpinner } from '../../components/LoadingSpinner'
import { getMyProfile } from '../../api/users'
import { ConfirmModal } from '../../components/ConfirmModal'
import { MemberActionsMenu, type MemberAction } from './MemberActionsMenu'

export function ChapterDetailPage() {
	const { id } = useParams<{ id: string }>()
	const navigate = useNavigate()
	const [searchParams, setSearchParams] = useSearchParams()
	const user = useAuthStore((s) => s.user)

	const [chapter, setChapter] = useState<Partial<Chapter> | null>(null)
	const [loading, setLoading] = useState(true)
	const [name, setName] = useState('')
	const [error, setError] = useState<string | null>(null)
	const [meetings, setMeetings] = useState<Meeting[]>([])
	const [meetingsLoading, setMeetingsLoading] = useState(false)
	const [showConfirm, setShowConfirm] = useState(false)
	const [showEditMemberModal, setShowEditMemberModal] = useState(false)
	const [editingMemberId, setEditingMemberId] = useState<string | null>(null)
	const [editingMemberName, setEditingMemberName] = useState('')
	const [editingMemberEncryptedBlob, setEditingMemberEncryptedBlob] = useState<string | null>(null)
	const [editingMemberNonce, setEditingMemberNonce] = useState<string | null>(null)
	const [memberBusyId, setMemberBusyId] = useState<string | null>(null)
	const [memberError, setMemberError] = useState<string | null>(null)
	const [pendingAdmin, setPendingAdmin] = useState<{ id: string; name: string } | null>(null)
	const [pendingRemoval, setPendingRemoval] = useState<{ id: string; name: string } | null>(null)

	const [editing, setEditing] = useState(false)
	const [editName, setEditName] = useState('')
	const [editDescription, setEditDescription] = useState('')
	const [saving, setSaving] = useState(false)
	const [editError, setEditError] = useState<string | null>(null)

	const [deleting, setDeleting] = useState(false)
	const [showLeaveConfirm, setShowLeaveConfirm] = useState(false)
	const [leaving, setLeaving] = useState(false)
	const [leaveError, setLeaveError] = useState<string | null>(null)

	useEffect(() => {
		getMyProfile()
			.then(p => {
				setName(p.name ?? '')
			})
			.catch(() => setError('Failed to load profile'))
	},[])

	useEffect(() => {
	  if (!id) return
	  getChapterAndSetKey(id)
	    .then(chapter => {
	      setChapter(chapter)
	      setEditName(chapter.name)
	      setEditDescription(chapter.description ?? '')
	      // Fetch meetings for this chapter
	      setMeetingsLoading(true)
	      return getMeetingsByChapterId(id)
	    })
	    .then(fetchedMeetings => {
	      setMeetings(fetchedMeetings)
	      setMeetingsLoading(false)
	    })
	    .catch(err => {
	      console.error(err)
	      setError('Failed to load chapter')
	      setMeetingsLoading(false)
	    })
	    .finally(() => setLoading(false))
	}, [id])

	// Auto-open the name modal when navigating from invite acceptance with ?setName=true
	useEffect(() => {
		if (searchParams.has('setName') && user && chapter) {
			const currentUserMember = chapter.chapterMembers?.find(m => m.userId === user.id)
			if (currentUserMember) {
				setEditingMemberId(currentUserMember.id)
				setEditingMemberName(user.user_metadata?.name || user.email || '')
				setEditingMemberEncryptedBlob(currentUserMember.encryptedBlob || null)
				setEditingMemberNonce(currentUserMember.nonce || null)
				setShowEditMemberModal(true)
				setSearchParams({})
			}
		}
	}, [searchParams, user, chapter, setSearchParams])

	const isAdmin = chapter?.chapterMembers?.some(m => m.userId === user?.id && m.role === 'ADMIN') ?? false
	const isCreator = chapter?.creatorId === user?.id

	const handleSave = async (e: React.FormEvent) => {
	  e.preventDefault()
	  if (!id) return
	  setSaving(true)
	  setEditError(null)
	  try {
	    const {name, description} = await updateChapter(id, { name: editName, description: editDescription || undefined, createdAt: chapter!.createdAt! })
		const newChap = {...chapter,name,description};
	    setChapter(newChap)
	    setEditing(false)
	  } catch {
	    setEditError('Failed to update chapter')
	  } finally {
	    setSaving(false)
	  }
	}

	const handleLeave = async () => {
	  if (!id) return
	  setLeaving(true)
	  setLeaveError(null)
	  try {
	    await leaveChapter(id)
	    navigate('/profile')
	  } catch {
	    setLeaveError('Failed to leave chapter')
	    setLeaving(false)
	    setShowLeaveConfirm(false)
	  }
	}

	const handleDelete = async () => {
	  setDeleting(true)
	  try {
	    await deleteChapter(id!)
	    navigate('/profile')
	  } catch {
	    setError('Failed to delete chapter')
	    setDeleting(false)
	  }
	}

	const handleEditMemberName = (memberId: string, currentName: string, encryptedBlob?: string | null, nonce?: string | null) => {
		setEditingMemberId(memberId)
		setEditingMemberName(currentName)
		setEditingMemberEncryptedBlob(encryptedBlob || null)
		setEditingMemberNonce(nonce || null)
		setShowEditMemberModal(true)
	}

	const handleSaveMemberName = async (name: string) => {
		if (!editingMemberId || !id) throw new Error('Member or chapter ID not found')
		await updateMemberName(editingMemberId, id, name, editingMemberEncryptedBlob, editingMemberNonce)
		setShowEditMemberModal(false)
		// Reload the chapter to show updated member names
		try {
			const updated = await getChapterAndSetKey(id)
			setChapter(updated)
		} catch (err) {
			console.error('Failed to reload chapter:', err)
		}
	}

	const updateMemberRole = async (memberId: string, role: 'ADMIN' | 'MEMBER', request: (id: string) => Promise<void>, failMessage: string) => {
		setMemberBusyId(memberId)
		setMemberError(null)
		try {
			await request(memberId)
			setChapter(prev => prev ? {
				...prev,
				chapterMembers: prev.chapterMembers?.map(m => m.id === memberId ? { ...m, role } : m)
			} : prev)
		} catch {
			setMemberError(failMessage)
		} finally {
			setMemberBusyId(null)
		}
	}

	const handleMakeAdmin = (memberId: string) => updateMemberRole(memberId, 'ADMIN', makeMemberAdmin, 'Failed to make admin')
	const handleConfirmMakeAdmin = async () => {
		if (!pendingAdmin) return
		await handleMakeAdmin(pendingAdmin.id)
		setPendingAdmin(null)
	}

	const handleConfirmRemove = async () => {
		if (!pendingRemoval) return
		const { id } = pendingRemoval
		setMemberBusyId(id)
		setMemberError(null)
		try {
			await removeMemberFromChapter(id)
			setChapter(prev => prev ? {
				...prev,
				chapterMembers: prev.chapterMembers?.filter(m => m.id !== id)
			} : prev)
		} catch {
			setMemberError('Failed to remove member')
		} finally {
			setMemberBusyId(null)
			setPendingRemoval(null)
		}
	}
	const handleRemoveAdmin = (memberId: string) => updateMemberRole(memberId, 'MEMBER', removeMemberAdmin, 'Failed to remove admin')

	if (loading) {
		return <div className="flex flex-col items-center justify-center min-h-screen">
				<div>Loading chapter…</div>
				<LoadingSpinner />
			</div>	
	}

	if (error || !chapter) {
	  return (
	    <div className="flex flex-col items-center justify-center min-h-screen text-stone-muted gap-4">
	      <p>{error ?? 'Chapter not found'}</p>
	      <button onClick={() => navigate('/profile')} className="text-terracotta hover:underline text-sm">Back to my profile</button>
	    </div>
	  )
	}
	return (
	  	<div className="min-h-screen bg-cream">
			<Nav showLogout={true} showProfile={true} username={name}/>

			<main className="max-w-2xl mx-auto px-4 py-10">
				<button onClick={() => navigate('/profile')} className="text-med font-bold underline text-stone-muted hover:text-stone inline-block">
					{'← My Profile'}
				</button>
				<ChapterHeader
					chapter={chapter}
					editing={editing}
					editName={editName}
					editDescription={editDescription}
					editError={editError}
					saving={saving}
					deleting={deleting}
					isAdmin={isAdmin}
					onEdit={() => setEditing(true)}
					onEditNameChange={setEditName}
					onEditDescriptionChange={setEditDescription}
					onSave={handleSave}
					onCancel={() => setEditing(false)}
				/>

				<MeetingsList
					chapterId={id!}
					meetings={meetings}
					loading={meetingsLoading}
					onMeetingCreated={meeting => setMeetings(prev => [...prev, meeting])}
					onMeetingDeleted={id => setMeetings(prev => prev.filter(m => m.id !== id))}
				/>

				<div className="bg-white rounded border border-warm-border p-6 mb-7" style={{ boxShadow: 'var(--shadow)' }}>
					<h3 className="font-heading text-forest-deep mb-2">Members</h3>
					{memberError && <p className="text-sm text-red-600 mb-3">{memberError}</p>}
					<ul className="divide-y divide-warm-border">
					{chapter?.chapterMembers?.map(member => {
						const isCurrentUser = member.userId === user?.id
						// Display member's name from encrypted blob (if available) or fall back to user's profile name or unknown
						const displayName = member.name || 'Unknown'
						const isOwner = member.userId === chapter?.creatorId
						const memberActions: MemberAction[] = []
						if (isCurrentUser) {
							memberActions.push({ label: 'Edit', onSelect: () => handleEditMemberName(member.id, displayName, member.encryptedBlob, member.nonce) })
						}
						if (isAdmin && member.role !== 'ADMIN') {
							memberActions.push({ label: 'Make admin', onSelect: () => setPendingAdmin({ id: member.id, name: displayName }) })
						}
						if (isCreator && member.role === 'ADMIN' && !isOwner) {
							memberActions.push({ label: 'Remove admin', onSelect: () => handleRemoveAdmin(member.id), danger: true })
						}
						const canRemove = !isCurrentUser && !isOwner && (isCreator || (isAdmin && member.role === 'MEMBER'))
						if (canRemove) {
							memberActions.push({ label: 'Remove member', onSelect: () => setPendingRemoval({ id: member.id, name: displayName }), danger: true })
						}
						return (
							<li key={member.id} className="py-3 flex justify-between items-center">
								<div className="flex-1">
									<span className="text-sm text-stone">{displayName}{isCurrentUser ? ' (you)' : ''}</span>
								</div>
								<div className="flex items-center gap-2">
									{memberBusyId === member.id && <span className="text-xs text-stone-muted">Saving…</span>}
									<span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
										member.role === 'ADMIN'
										? 'bg-forest-light text-forest'
										: 'bg-cream text-stone-muted'
									}`}>
										{member.userId === chapter?.creatorId ? 'owner' : member.role.toLowerCase()}
									</span>
									{memberActions.length > 0 && (
										<MemberActionsMenu actions={memberActions} disabled={memberBusyId === member.id} />
									)}
								</div>
							</li>
						)
					})}
					</ul>
				</div>
				<div className="bg-white rounded border border-warm-border p-6" style={{ boxShadow: 'var(--shadow)' }}>
				<h3 className="font-heading text-alert mb-4 transition-colors">Danger Zone</h3>
					<div>			
						{isCreator && <button
							onClick={() => setShowConfirm(true)}
							disabled={deleting}
							className="px-3 py-1 text-sm border border-alert text-alert rounded hover:bg-alert-light transition-colors disabled:opacity-50"
						>
							{deleting ? 'Deleting Chapter…' : 'Delete Chapter'}
						</button>}
						{!isCreator && (
							<button
								onClick={() => setShowLeaveConfirm(true)}
								disabled={leaving}
								className="px-3 py-1 text-sm border border-alert text-alert rounded hover:bg-alert-light transition-colors disabled:opacity-50"
							>
								{leaving ? 'Leaving Chapter…' : 'Leave Chapter'}
							</button>
						)}
						{leaveError && <p className="text-sm text-red-600 mt-3">{leaveError}</p>}
						{showConfirm && (
							<ConfirmModal
								header="Delete Chapter?"
								bodyText={<>This will permanently delete the the <span className="text-stone font-medium">{chapter.name}</span> chapter.</>}
								confirmText="Delete"
								onConfirm={handleDelete}
								onCancel={() => setShowConfirm(false)}
								confirming={deleting}
							/>
						)}
					</div>	
				</div>
				{showLeaveConfirm && (
					<ConfirmModal
						header={`Leave ${chapter.name}?`}
						bodyText="You'll lose access to this chapter right away. The chapter key you already have stays with you, so anything you've already copied stays readable to you."
						confirmText="Leave"
						onConfirm={handleLeave}
						onCancel={() => setShowLeaveConfirm(false)}
						confirming={leaving}
					/>
				)}
				{pendingAdmin && (
					<ConfirmModal
						header={`Make ${pendingAdmin.name} an admin?`}
						bodyText={
							<>
								<span className="block mb-2">Admins can also:</span>
								<ul className="list-disc pl-5 mb-3 space-y-1">
									<li>Edit the chapter name and description</li>
									<li>Make other members admins</li>
									<li>Remove members from the group</li>
									<li>Delete meetings</li>
								</ul>
								<span className="block">Only the chapter owner can remove admin access.</span>
							</>
						}
						confirmText="Make admin"
						confirmColor="bg-forest"
						confirming={memberBusyId === pendingAdmin.id}
						onConfirm={handleConfirmMakeAdmin}
						onCancel={() => setPendingAdmin(null)}
					/>
				)}
				{pendingRemoval && (
					<ConfirmModal
						header={`Remove ${pendingRemoval.name} from the chapter?`}
						bodyText="They lose access to this chapter right away. They keep the chapter key they already have, so anything they have already copied stays readable to them."
						confirmText="Remove"
						confirming={memberBusyId === pendingRemoval.id}
						onConfirm={handleConfirmRemove}
						onCancel={() => setPendingRemoval(null)}
					/>
				)}
				<MemberNameModal
					isOpen={showEditMemberModal}
					initialName={editingMemberName}
					memberEncryptedBlob={editingMemberEncryptedBlob}
					memberNonce={editingMemberNonce}
					chapter={chapter}
					onSave={handleSaveMemberName}
					onCancel={() => setShowEditMemberModal(false)}
					showCancel={true}
				/>
			</main>
	  	</div>
	)
}
