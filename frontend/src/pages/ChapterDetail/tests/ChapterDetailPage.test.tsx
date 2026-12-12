import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChapterDetailPage } from '../ChapterDetailPage'
import { useAuthStore } from '../../../store/authStore'
import { getChapterAndSetKey, deleteChapter, leaveChapter } from '../../../api/chapters'
import { getMeetingsByChapterId } from '../../../api/meetings'
import { updateMemberName, makeMemberAdmin, removeMemberAdmin, removeMemberFromChapter } from '../../../api/members'
import { getMyProfile } from '../../../api/users'
import type { Chapter } from '../../../api/types'
import { MeetingStatus } from '../../../api/types'

const navigateMock = vi.fn()
let searchParamsValue = new URLSearchParams()
const setSearchParamsMock = vi.fn((next: Record<string, string>) => {
  searchParamsValue = new URLSearchParams(next)
})

vi.mock('react-router-dom', () => ({
  useParams: () => ({ id: 'c1' }),
  useNavigate: () => navigateMock,
  useSearchParams: () => [searchParamsValue, setSearchParamsMock],
}))

vi.mock('../../../store/authStore', () => ({
  useAuthStore: vi.fn(),
}))

vi.mock('../../../components/Nav', () => ({
  Nav: () => <div data-testid="nav" />,
}))

vi.mock('../ChapterHeader', () => ({
  ChapterHeader: ({ chapter, isAdmin }: { chapter: Partial<Chapter>; isAdmin: boolean }) => (
    <div data-testid="chapter-header">
      <span>{chapter.name}</span>
      <span>{isAdmin ? 'admin' : 'not-admin'}</span>
    </div>
  ),
}))

vi.mock('../MeetingsList', () => ({
  MeetingsList: ({ meetings, loading }: { meetings: unknown[]; loading: boolean }) => (
    <div data-testid="meetings-list">{loading ? 'loading meetings' : `${meetings.length} meetings`}</div>
  ),
}))

vi.mock('../../../components/MemberNameModal', () => ({
  MemberNameModal: ({
    isOpen,
    initialName,
    onSave,
    onCancel,
  }: {
    isOpen: boolean
    initialName: string
    onSave: (name: string) => void
    onCancel?: () => void
  }) =>
    isOpen ? (
      <div data-testid="member-name-modal">
        <span>{initialName}</span>
        <button onClick={() => onSave('New Name')}>Save name</button>
        <button onClick={onCancel}>Cancel name</button>
      </div>
    ) : null,
}))

vi.mock('../../../components/ConfirmModal', () => ({
  ConfirmModal: ({
    header,
    bodyText,
    confirmText = 'Confirm',
    onConfirm,
    onCancel,
  }: {
    header: string
    bodyText?: unknown
    confirmText?: string
    onConfirm: () => void
    onCancel: () => void
  }) => (
    <div data-testid="confirm-modal">
      <span>{header}</span>
      <div>{bodyText as never}</div>
      <button onClick={onConfirm}>{confirmText}</button>
      <button onClick={onCancel}>Cancel</button>
    </div>
  ),
}))

vi.mock('../../../components/LoadingSpinner', () => ({
  LoadingSpinner: () => <div data-testid="spinner" />,
}))

vi.mock('../../../api/chapters', () => ({
  getChapterAndSetKey: vi.fn(),
  updateChapter: vi.fn(),
  deleteChapter: vi.fn(),
  leaveChapter: vi.fn(),
}))

vi.mock('../../../api/meetings', () => ({
  getMeetingsByChapterId: vi.fn(),
}))

vi.mock('../../../api/members', () => ({
  updateMemberName: vi.fn(),
  makeMemberAdmin: vi.fn(),
  removeMemberAdmin: vi.fn(),
  removeMemberFromChapter: vi.fn(),
}))

vi.mock('../../../api/users', () => ({
  getMyProfile: vi.fn(),
}))

function makeChapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: 'c1',
    creatorId: 'user-1',
    isPublic: false,
    encryptedBlob: null,
    nonce: null,
    encryptedChapterKey: null,
    keyNonce: null,
    name: 'Sci-Fi Book Club',
    description: 'We read sci-fi.',
    createdAt: '2026-01-01T00:00:00.000Z',
    chapterMembers: [
      { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
    ],
    ...overrides,
  }
}

function mockUser(id: string) {
  vi.mocked(useAuthStore).mockImplementation((selector) =>
    selector({ user: { id, email: 'alex@example.com', user_metadata: { name: 'Alex' } } } as never)
  )
}

// Opens a member's actions menu and returns the menu item with the given label.
async function openMemberAction(user: ReturnType<typeof userEvent.setup>, memberName: string, label: string) {
  const row = (await screen.findByText(memberName, { exact: false })).closest('li') as HTMLElement
  await user.click(within(row).getByRole('button', { name: 'Member actions' }))
  return screen.getByRole('menuitem', { name: label })
}

describe('ChapterDetailPage', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    setSearchParamsMock.mockClear()
    searchParamsValue = new URLSearchParams()
    vi.mocked(getMyProfile).mockResolvedValue({ id: 'user-1', email: 'alex@example.com', name: 'Alex', avatarUrl: null, timezone: 'UTC' })
    vi.mocked(getMeetingsByChapterId).mockResolvedValue([])
    mockUser('user-1')
  })

  it('shows a loading spinner while the chapter is loading', () => {
    vi.mocked(getChapterAndSetKey).mockReturnValue(new Promise(() => {}))
    render(<ChapterDetailPage />)
    expect(screen.getByText('Loading chapter…')).toBeInTheDocument()
    expect(screen.getByTestId('spinner')).toBeInTheDocument()
  })

  it('shows an error state when loading the chapter fails', async () => {
    vi.mocked(getChapterAndSetKey).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    expect(await screen.findByText('Failed to load chapter')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to my profile' }))
    expect(navigateMock).toHaveBeenCalledWith('/profile')
  })

  it('renders the chapter header and meetings list once loaded', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(makeChapter())
    vi.mocked(getMeetingsByChapterId).mockResolvedValue([
      { id: 'm1', chapterId: 'c1', scheduledAt: '2026-10-01T00:00:00.000Z', duration: 30, status: MeetingStatus.SCHEDULED, recurringGroupId: null },
    ])
    render(<ChapterDetailPage />)

    expect(await screen.findByText('Sci-Fi Book Club')).toBeInTheDocument()
    expect(screen.getByTestId('meetings-list')).toHaveTextContent('1 meetings')
  })

  it('marks the current user as admin when they hold the ADMIN role', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(makeChapter())
    render(<ChapterDetailPage />)
    expect(await screen.findByTestId('chapter-header')).toHaveTextContent('admin')
  })

  it('marks the current user as not-admin when they only hold the MEMBER role', async () => {
    mockUser('user-2')
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    render(<ChapterDetailPage />)
    expect(await screen.findByText('not-admin')).toBeInTheDocument()
  })

  it('shows the danger zone only for the chapter creator', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(makeChapter({ creatorId: 'user-1' }))
    render(<ChapterDetailPage />)
    expect(await screen.findByText('Danger Zone')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Leave Chapter' })).not.toBeInTheDocument()
  })

  it('offers Leave Chapter instead of Delete Chapter for non-creators', async () => {
    mockUser('user-2')
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        creatorId: 'user-1',
        chapterMembers: [{ id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' }],
      })
    )
    render(<ChapterDetailPage />)
    await screen.findByTestId('chapter-header')
    expect(screen.getByText('Danger Zone')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Chapter' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Leave Chapter' })).toBeInTheDocument()
  })

  it('deletes the chapter and navigates away on confirm', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(makeChapter())
    vi.mocked(deleteChapter).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await screen.findByRole('button', { name: 'Delete Chapter' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(deleteChapter).toHaveBeenCalledWith('c1'))
    expect(navigateMock).toHaveBeenCalledWith('/profile')
  })

  it('auto-opens the member name modal when navigating with ?setName=true', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(makeChapter())
    searchParamsValue = new URLSearchParams({ setName: 'true' })
    render(<ChapterDetailPage />)

    expect(await screen.findByTestId('member-name-modal')).toBeInTheDocument()
    expect(setSearchParamsMock).toHaveBeenCalledWith({})
  })

  it('saves an edited member name and reloads the chapter', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(makeChapter())
    vi.mocked(updateMemberName).mockResolvedValue({ id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'New Name' })
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await openMemberAction(user, 'Alex', 'Edit'))
    await user.click(screen.getByRole('button', { name: 'Save name' }))

    await waitFor(() => expect(updateMemberName).toHaveBeenCalledWith('member-1', 'c1', 'New Name', null, null))
    expect(getChapterAndSetKey).toHaveBeenCalledTimes(2)
  })

  it('shows a "Make admin" button only on non-admin members when the viewer is an admin', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    render(<ChapterDetailPage />)

    await screen.findByText('Jamie')
    const user = userEvent.setup()
    expect(await openMemberAction(user, 'Jamie', 'Make admin')).toBeInTheDocument()
  })

  it('hides the "Make admin" button from non-admin viewers', async () => {
    mockUser('user-2')
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    render(<ChapterDetailPage />)

    const alexRow = (await screen.findByText('Alex', { exact: false })).closest('li') as HTMLElement
    expect(within(alexRow).queryByRole('button', { name: 'Member actions' })).not.toBeInTheDocument()
  })

  it('promotes a member to admin and updates their role badge', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    vi.mocked(makeMemberAdmin).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await openMemberAction(user, 'Jamie', 'Make admin'))
    await user.click(await screen.findByRole('button', { name: 'Make admin' }))

    await waitFor(() => expect(makeMemberAdmin).toHaveBeenCalledWith('member-2'))
    expect(screen.getByText('Jamie').closest('li')).toHaveTextContent('admin')
    expect(getChapterAndSetKey).toHaveBeenCalledTimes(1)
  })

  it('asks for confirmation before making a member admin, and does nothing on cancel', async () => {
    vi.mocked(makeMemberAdmin).mockClear()
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await openMemberAction(user, 'Jamie', 'Make admin'))

    const modal = await screen.findByTestId('confirm-modal')
    expect(modal).toHaveTextContent('Make Jamie an admin?')
    expect(modal).toHaveTextContent('Edit the chapter name and description')
    expect(modal).toHaveTextContent('Make other members admins')
    expect(modal).toHaveTextContent('Delete meetings')

    await user.click(within(modal).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByTestId('confirm-modal')).not.toBeInTheDocument()
    expect(makeMemberAdmin).not.toHaveBeenCalled()
  })

  it('shows an error and keeps the member as a non-admin when promotion fails', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    vi.mocked(makeMemberAdmin).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await openMemberAction(user, 'Jamie', 'Make admin'))
    await user.click(await screen.findByRole('button', { name: 'Make admin' }))

    expect(await screen.findByText('Failed to make admin')).toBeInTheDocument()
    expect(await openMemberAction(user, 'Jamie', 'Make admin')).toBeInTheDocument()
  })

  it('shows a "Remove admin" button only to the owner, and not on the owner\'s own row', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'ADMIN', name: 'Jamie' },
          { id: 'member-3', userId: 'user-3', chapterId: 'c1', role: 'MEMBER', name: 'Sam' },
        ],
      })
    )
    render(<ChapterDetailPage />)

    const user = userEvent.setup()
    await screen.findByText('Jamie')
    expect(await openMemberAction(user, 'Jamie', 'Remove admin')).toBeInTheDocument()

    const alexRow = screen.getByText('Alex', { exact: false }).closest('li') as HTMLElement
    await user.click(within(alexRow).getByRole('button', { name: 'Member actions' }))
    expect(screen.queryByRole('menuitem', { name: 'Remove admin' })).not.toBeInTheDocument()
  })

  it('hides "Remove admin" from admins who are not the owner', async () => {
    mockUser('user-2')
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'ADMIN', name: 'Jamie' },
        ],
      })
    )
    render(<ChapterDetailPage />)

    const user = userEvent.setup()
    await screen.findByText('Jamie', { exact: false })
    expect(await openMemberAction(user, 'Jamie', 'Edit')).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Remove admin' })).not.toBeInTheDocument()
  })

  it('shows an "owner" pill on the creator and an "admin" pill on other admins', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        creatorId: 'user-1',
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'ADMIN', name: 'Jamie' },
        ],
      })
    )
    render(<ChapterDetailPage />)

    await screen.findByText('Jamie')
    expect(screen.getByText('Alex', { exact: false }).closest('li')).toHaveTextContent('owner')
    expect(screen.getByText('Jamie').closest('li')).toHaveTextContent('admin')
    expect(screen.getByText('Alex', { exact: false }).closest('li')).not.toHaveTextContent('admin')
  })

  it('demotes an admin and updates their role badge', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'ADMIN', name: 'Jamie' },
        ],
      })
    )
    vi.mocked(removeMemberAdmin).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await openMemberAction(user, 'Jamie', 'Remove admin'))

    await waitFor(() => expect(removeMemberAdmin).toHaveBeenCalledWith('member-2'))
    await waitFor(() => expect(screen.getByText('Jamie').closest('li')).toHaveTextContent('member'))
    expect(await openMemberAction(user, 'Jamie', 'Make admin')).toBeInTheDocument()
  })

  it('lets the owner remove any member except the owner, but not the owner\'s own row', async () => {
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'ADMIN', name: 'Jamie' },
          { id: 'member-3', userId: 'user-3', chapterId: 'c1', role: 'MEMBER', name: 'Sam' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    expect(await openMemberAction(user, 'Sam', 'Remove member')).toBeInTheDocument()
    expect(await openMemberAction(user, 'Jamie', 'Remove member')).toBeInTheDocument()

    const alexRow = screen.getByText('Alex', { exact: false }).closest('li') as HTMLElement
    await user.click(within(alexRow).getByRole('button', { name: 'Member actions' }))
    expect(screen.queryByRole('menuitem', { name: 'Remove member' })).not.toBeInTheDocument()
  })

  it('lets an admin remove regular members but not other admins', async () => {
    mockUser('user-2')
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'ADMIN', name: 'Jamie' },
          { id: 'member-3', userId: 'user-3', chapterId: 'c1', role: 'MEMBER', name: 'Sam' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    expect(await openMemberAction(user, 'Sam', 'Remove member')).toBeInTheDocument()

    const jamieRow = screen.getByText('Jamie', { exact: false }).closest('li') as HTMLElement
    await user.click(within(jamieRow).getByRole('button', { name: 'Member actions' }))
    expect(screen.queryByRole('menuitem', { name: 'Remove member' })).not.toBeInTheDocument()

    const alexRow = screen.getByText('Alex', { exact: false }).closest('li') as HTMLElement
    expect(within(alexRow).queryByRole('button', { name: 'Member actions' })).not.toBeInTheDocument()
  })

  it('removes a member after confirmation and drops them from the list', async () => {
    vi.mocked(removeMemberFromChapter).mockResolvedValue(undefined)
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-3', userId: 'user-3', chapterId: 'c1', role: 'MEMBER', name: 'Sam' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await openMemberAction(user, 'Sam', 'Remove member'))
    const modal = await screen.findByTestId('confirm-modal')
    expect(modal).toHaveTextContent('Remove Sam from the chapter?')
    await user.click(within(modal).getByRole('button', { name: 'Remove' }))

    await waitFor(() => expect(removeMemberFromChapter).toHaveBeenCalledWith('member-3'))
    await waitFor(() => expect(screen.queryByText('Sam', { exact: false })).not.toBeInTheDocument())
  })

  it('shows an error and keeps the member when removal fails', async () => {
    vi.mocked(removeMemberFromChapter).mockRejectedValue(new Error('boom'))
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-3', userId: 'user-3', chapterId: 'c1', role: 'MEMBER', name: 'Sam' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await openMemberAction(user, 'Sam', 'Remove member'))
    await user.click(within(await screen.findByTestId('confirm-modal')).getByRole('button', { name: 'Remove' }))

    expect(await screen.findByText('Failed to remove member')).toBeInTheDocument()
    expect(screen.getByText('Sam', { exact: false })).toBeInTheDocument()
  })

  it('leaves the chapter after confirmation and returns to the profile', async () => {
    mockUser('user-2')
    vi.mocked(leaveChapter).mockResolvedValue(undefined)
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        creatorId: 'user-1',
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await screen.findByRole('button', { name: 'Leave Chapter' }))
    const modal = await screen.findByTestId('confirm-modal')
    expect(modal).toHaveTextContent('Leave Sci-Fi Book Club?')
    await user.click(within(modal).getByRole('button', { name: 'Leave' }))

    await waitFor(() => expect(leaveChapter).toHaveBeenCalledWith('c1'))
    expect(navigateMock).toHaveBeenCalledWith('/profile')
  })

  it('shows an error and stays on the chapter when leaving fails', async () => {
    mockUser('user-2')
    vi.mocked(leaveChapter).mockRejectedValue(new Error('boom'))
    vi.mocked(getChapterAndSetKey).mockResolvedValue(
      makeChapter({
        creatorId: 'user-1',
        chapterMembers: [
          { id: 'member-1', userId: 'user-1', chapterId: 'c1', role: 'ADMIN', name: 'Alex' },
          { id: 'member-2', userId: 'user-2', chapterId: 'c1', role: 'MEMBER', name: 'Jamie' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<ChapterDetailPage />)

    await user.click(await screen.findByRole('button', { name: 'Leave Chapter' }))
    await user.click(within(await screen.findByTestId('confirm-modal')).getByRole('button', { name: 'Leave' }))

    expect(await screen.findByText('Failed to leave chapter')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Leave Chapter' })).toBeInTheDocument()
    expect(navigateMock).not.toHaveBeenCalled()
  })
})
