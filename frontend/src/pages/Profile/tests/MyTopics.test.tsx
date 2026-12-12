import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MyTopics } from '../MyTopics'
import { createPersonalTopic, deleteTopic, getPersonalTopics, updatePersonalTopic } from '../../../api/topics'
import { ensurePersonalThemes, getPersonalThemes } from '../../../api/personalThemes'
import type { Chapter, Topic } from '../../../api/types'

vi.mock('../../../api/topics', () => ({
  getPersonalTopics: vi.fn(),
  createPersonalTopic: vi.fn(),
  updatePersonalTopic: vi.fn(),
  deleteTopic: vi.fn(),
}))

vi.mock('../../../api/personalThemes', () => ({
  getPersonalThemes: vi.fn(),
  ensurePersonalThemes: vi.fn(),
}))

// The shared form: submitting reports a fixed title with the theme names chosen in each test.
let formThemes: { name: string }[] = []
vi.mock('../../Meetings/TopicForm', () => ({
  TopicForm: ({
    onSubmit,
    initialTitle,
    submitLabel,
  }: {
    onSubmit: (data: { title: string; description: string; url: string; themes: { name: string }[] }) => void
    initialTitle?: string
    submitLabel?: string
  }) => (
    <button onClick={() => onSubmit({ title: initialTitle || 'New Idea', description: 'Some notes', url: '', themes: formThemes })}>
      Submit {submitLabel}
    </button>
  ),
}))

vi.mock('../../Meetings/TopicCard', () => ({
  TopicCard: ({
    topic,
    chapterThemes,
    onEdit,
    onDelete,
    onSend,
  }: {
    topic: Topic
    chapterThemes: { id: string; name: string }[]
    onEdit: (t: Topic) => void
    onDelete: (id: string) => void
    onSend?: (t: Topic) => void
  }) => (
    <div>
      <span>card:{topic.title}</span>
      <span>themes:{(topic.themeIds ?? []).map(id => chapterThemes.find(t => t.id === id)?.name).join(',')}</span>
      <button onClick={() => onEdit(topic)}>Edit {topic.title}</button>
      <button onClick={() => onDelete(topic.id)}>Delete {topic.title}</button>
      {onSend && <button onClick={() => onSend(topic)}>Send {topic.title}</button>}
    </div>
  ),
}))

vi.mock('../SendTopicModal', () => ({
  SendTopicModal: ({
    topic,
    themeNames,
    onClose,
    onSent,
  }: {
    topic: Topic
    themeNames: string[]
    onClose: () => void
    onSent: () => void
  }) => (
    <div data-testid="send-modal">
      <span>sending:{topic.title}</span>
      <span>names:{themeNames.join(',')}</span>
      <button onClick={onSent}>Finish send</button>
      <button onClick={onClose}>Close send</button>
    </div>
  ),
}))

const chapters: Chapter[] = [
  { id: 'c1', creatorId: 'u1', isPublic: false, encryptedBlob: null, nonce: null, encryptedChapterKey: null, keyNonce: null, name: 'Sci-Fi Club', description: null, createdAt: '2026-01-01T00:00:00.000Z' },
]

function makeTopic(overrides: Partial<Topic> = {}): Topic {
  return {
    id: 'p1', type: 'PERSONAL', chapterId: null, ownerId: 'u1', status: 'PENDING',
    createdAt: '2026-01-01T00:00:00.000Z', title: 'Dune', description: null, themeIds: ['th1'],
    ...overrides,
  }
}

describe('MyTopics', () => {
  beforeEach(() => {
    formThemes = [{ name: 'Sci-Fi' }]
    vi.mocked(getPersonalTopics).mockResolvedValue([makeTopic()])
    vi.mocked(getPersonalThemes).mockResolvedValue([{ id: 'th1', name: 'Sci-Fi' }])
    vi.mocked(ensurePersonalThemes).mockResolvedValue([{ id: 'th1', name: 'Sci-Fi' }])
  })

  it('lists the user\'s personal topics with their themes resolved from the personal theme list', async () => {
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)
    expect(await screen.findByText('card:Dune')).toBeInTheDocument()
    expect(screen.getByText('themes:Sci-Fi')).toBeInTheDocument()
  })

  it('shows an empty state when there are no topics', async () => {
    vi.mocked(getPersonalTopics).mockResolvedValue([])
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)
    expect(await screen.findByText("You haven't saved any topics yet.")).toBeInTheDocument()
  })

  it('shows an error when loading fails', async () => {
    vi.mocked(getPersonalTopics).mockRejectedValue(new Error('boom'))
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)
    expect(await screen.findByText('Failed to load your topics')).toBeInTheDocument()
  })

  it('adds a topic: finds or creates its personal themes, then stores their ids', async () => {
    vi.mocked(getPersonalTopics).mockResolvedValue([])
    vi.mocked(ensurePersonalThemes).mockResolvedValue([{ id: 'th-new', name: 'Memoir' }])
    vi.mocked(createPersonalTopic).mockResolvedValue(makeTopic({ id: 'p2', title: 'New Idea', themeIds: ['th-new'] }))
    formThemes = [{ name: 'Memoir' }]
    const user = userEvent.setup()
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)

    await user.click(await screen.findByRole('button', { name: 'Submit Add' }))

    await waitFor(() => expect(ensurePersonalThemes).toHaveBeenCalledWith(['Memoir']))
    expect(createPersonalTopic).toHaveBeenCalledWith({ title: 'New Idea', description: 'Some notes', url: undefined, themeIds: ['th-new'] })
    expect(await screen.findByText('card:New Idea')).toBeInTheDocument()
    // The new theme is now offered as a suggestion and resolves on the card.
    expect(screen.getByText('themes:Memoir')).toBeInTheDocument()
  })

  it('shows an error and adds nothing when adding fails', async () => {
    vi.mocked(getPersonalTopics).mockResolvedValue([])
    vi.mocked(createPersonalTopic).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)

    await user.click(await screen.findByRole('button', { name: 'Submit Add' }))

    expect(await screen.findByText('Failed to add topic')).toBeInTheDocument()
    expect(screen.queryByText(/^card:/)).not.toBeInTheDocument()
  })

  it('edits a topic inline with the shared form and updates the list', async () => {
    vi.mocked(updatePersonalTopic).mockResolvedValue(makeTopic({ description: 'Some notes' }))
    const user = userEvent.setup()
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)

    await user.click(await screen.findByRole('button', { name: 'Edit Dune' }))
    await user.click(screen.getByRole('button', { name: 'Submit Save' }))

    await waitFor(() => expect(updatePersonalTopic).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p1' }),
      { title: 'Dune', description: 'Some notes', url: undefined, themeIds: ['th1'] }
    ))
    // Back to the card view.
    expect(await screen.findByText('card:Dune')).toBeInTheDocument()
  })

  it('removes a topic', async () => {
    vi.mocked(deleteTopic).mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)

    await user.click(await screen.findByRole('button', { name: 'Delete Dune' }))

    await waitFor(() => expect(deleteTopic).toHaveBeenCalledWith('p1'))
    expect(screen.queryByText('card:Dune')).not.toBeInTheDocument()
  })

  it('opens the send modal with the topic\'s theme names, and closes it once sent', async () => {
    const user = userEvent.setup()
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)

    await user.click(await screen.findByRole('button', { name: 'Send Dune' }))
    const modal = await screen.findByTestId('send-modal')
    expect(modal).toHaveTextContent('sending:Dune')
    expect(modal).toHaveTextContent('names:Sci-Fi')

    await user.click(within(modal).getByRole('button', { name: 'Finish send' }))

    expect(screen.queryByTestId('send-modal')).not.toBeInTheDocument()
    // Sending doesn't remove the personal topic, and no confirmation message is shown.
    expect(screen.getByText('card:Dune')).toBeInTheDocument()
    expect(screen.queryByText(/^Sent /)).not.toBeInTheDocument()
  })

  it('closes the send modal without sending', async () => {
    const user = userEvent.setup()
    render(<MyTopics chapters={chapters} chaptersLoading={false} />)

    await user.click(await screen.findByRole('button', { name: 'Send Dune' }))
    await user.click(within(await screen.findByTestId('send-modal')).getByRole('button', { name: 'Close send' }))

    expect(screen.queryByTestId('send-modal')).not.toBeInTheDocument()
  })

  it('hides the send action while chapters are still loading', async () => {
    render(<MyTopics chapters={[]} chaptersLoading={true} />)
    await screen.findByText('card:Dune')
    expect(screen.queryByRole('button', { name: 'Send Dune' })).not.toBeInTheDocument()
  })
})
