import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SendTopicModal } from '../SendTopicModal'
import { getMeetingsByChapterId } from '../../../api/meetings'
import { sendTopicToMeeting } from '../../../api/topics'
import { useAuthStore } from '../../../store/authStore'
import { MeetingStatus, type Chapter, type Meeting, type Topic } from '../../../api/types'

vi.mock('../../../api/meetings', () => ({
  getMeetingsByChapterId: vi.fn(),
}))

vi.mock('../../../api/topics', () => ({
  sendTopicToMeeting: vi.fn(),
}))

vi.mock('../../../store/authStore', () => ({
  useAuthStore: vi.fn(),
}))

function makeChapter(id: string, name: string): Chapter {
  return {
    id, creatorId: 'u1', isPublic: false, encryptedBlob: null, nonce: null, encryptedChapterKey: null, keyNonce: null,
    name, description: null, createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function makeMeeting(id: string, chapterId: string, scheduledAt: string, status = MeetingStatus.SCHEDULED): Meeting {
  return { id, chapterId, scheduledAt, duration: 60, status, recurringGroupId: null }
}

const topic: Topic = {
  id: 'p1', type: 'PERSONAL', chapterId: null, ownerId: 'u1', status: 'PENDING',
  createdAt: '2026-01-01T00:00:00.000Z', title: 'Dune', description: null,
}

const chapters = [makeChapter('c1', 'Sci-Fi Club'), makeChapter('c2', 'History Club')]

function renderModal(overrides: Partial<React.ComponentProps<typeof SendTopicModal>> = {}) {
  const props = { topic, chapters, themeNames: ['Sci-Fi', 'Memoir'], onClose: vi.fn(), onSent: vi.fn(), ...overrides }
  render(<SendTopicModal {...props} />)
  return props
}

describe('SendTopicModal', () => {
  beforeEach(() => {
    vi.mocked(useAuthStore).mockImplementation((selector) => selector({ timezone: 'UTC' } as never))
    vi.mocked(getMeetingsByChapterId).mockImplementation(async (chapterId: string) =>
      chapterId === 'c1'
        ? [
            makeMeeting('m-late', 'c1', '2026-12-01T18:00:00.000Z'),
            makeMeeting('m-done', 'c1', '2026-01-01T18:00:00.000Z', MeetingStatus.COMPLETED),
          ]
        : [
            makeMeeting('m-soon', 'c2', '2026-11-01T18:00:00.000Z', MeetingStatus.ACTIVE),
            makeMeeting('m-cancelled', 'c2', '2026-11-05T18:00:00.000Z', MeetingStatus.CANCELLED),
          ]
    )
  })

  it('lists only upcoming meetings across all chapters, soonest first', async () => {
    renderModal()

    const options = await screen.findAllByRole('radio')
    expect(options).toHaveLength(2)
    const labels = screen.getAllByRole('listitem').map(li => li.textContent)
    expect(labels[0]).toContain('History Club')
    expect(labels[1]).toContain('Sci-Fi Club')
    expect(screen.queryByText(/completed|cancelled/i)).not.toBeInTheDocument()
  })

  it('shows an empty state when there are no upcoming meetings', async () => {
    vi.mocked(getMeetingsByChapterId).mockResolvedValue([])
    renderModal()
    expect(await screen.findByText('You have no upcoming meetings.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('keeps Send disabled until a meeting is chosen', async () => {
    const user = userEvent.setup()
    renderModal()

    await screen.findAllByRole('radio')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()

    await user.click(screen.getAllByRole('radio')[0])
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
  })

  it('sends a copy to the chosen meeting with the topic\'s theme names, then reports success', async () => {
    vi.mocked(sendTopicToMeeting).mockResolvedValue({ ...topic, id: 'new', type: 'WHEEL', chapterId: 'c2' })
    const user = userEvent.setup()
    const props = renderModal()

    await screen.findAllByRole('radio')
    await user.click(screen.getAllByRole('radio')[0]) // History Club's m-soon
    await user.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(sendTopicToMeeting).toHaveBeenCalledWith(topic, ['Sci-Fi', 'Memoir'], { id: 'm-soon', chapterId: 'c2' }))
    expect(props.onSent).toHaveBeenCalledOnce()
  })

  it('shows an error and stays open when sending fails', async () => {
    vi.mocked(sendTopicToMeeting).mockRejectedValue(new Error('boom'))
    const user = userEvent.setup()
    const props = renderModal()

    await screen.findAllByRole('radio')
    await user.click(screen.getAllByRole('radio')[0])
    await user.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByText('Failed to send topic')).toBeInTheDocument()
    expect(props.onSent).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
  })

  it('still lists meetings from chapters that loaded when one chapter fails', async () => {
    vi.mocked(getMeetingsByChapterId).mockImplementation(async (chapterId: string) => {
      if (chapterId === 'c2') throw new Error('boom')
      return [makeMeeting('m-late', 'c1', '2026-12-01T18:00:00.000Z')]
    })
    renderModal()

    expect(await screen.findAllByRole('radio')).toHaveLength(1)
    expect(screen.getByText('Some chapters could not be loaded')).toBeInTheDocument()
  })

  it('closes without sending on Cancel', async () => {
    const user = userEvent.setup()
    const props = renderModal()

    await screen.findAllByRole('radio')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(props.onClose).toHaveBeenCalledOnce()
    expect(sendTopicToMeeting).not.toHaveBeenCalled()
  })
})
