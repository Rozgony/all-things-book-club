import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TopicModal } from '../TopicModal'
import type { Topic, Theme } from '../../../api/types'

const chapterThemes: Theme[] = [{ id: 't1', chapterId: 'c1', name: 'Sci-Fi', createdAt: '2026-01-01T00:00:00.000Z' }]

function makeTopic(overrides: Partial<Topic> = {}): Topic {
  return {
    id: 'topic-1',
    chapterId: 'c1',
    type: 'WHEEL',
    ownerId: null,
    status: 'SELECTED',
    createdAt: '2026-01-01T00:00:00.000Z',
    title: 'Dune',
    description: 'A sci-fi epic.',
    ...overrides,
  }
}

describe('TopicModal', () => {
  it('renders nothing when there is no topic', () => {
    const { container } = render(
      <TopicModal topic={null} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('renders the topic title, description, and theme tags', () => {
    render(
      <TopicModal topic={makeTopic({ themeIds: ['t1'] })} chapterThemes={chapterThemes} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} />
    )
    expect(screen.getByText('Dune')).toBeInTheDocument()
    expect(screen.getByText('A sci-fi epic.')).toBeInTheDocument()
    expect(screen.getByText('#Sci-Fi')).toBeInTheDocument()
  })

  it('shows who submitted the topic when a name is provided', () => {
    render(<TopicModal topic={makeTopic()} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} submittedBy="Alex" />)
    expect(screen.getByText('Submitted by Alex')).toBeInTheDocument()
  })

  it('renders the title as a link when a url is present', () => {
    render(<TopicModal topic={makeTopic({ url: 'https://example.com' })} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} />)
    expect(screen.getByRole('link', { name: 'Dune' })).toHaveAttribute('href', 'https://example.com')
  })

  it('calls onMarkDiscussed and onSkip with the topic in the default (non-read-only) mode', async () => {
    const onMarkDiscussed = vi.fn()
    const onSkip = vi.fn()
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic()} onMarkDiscussed={onMarkDiscussed} onSkip={onSkip} />)

    await user.click(screen.getByRole('button', { name: 'Mark Discussed' }))
    expect(onMarkDiscussed).toHaveBeenCalledWith(expect.objectContaining({ id: 'topic-1' }))

    await user.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onSkip).toHaveBeenCalledWith(expect.objectContaining({ id: 'topic-1' }))
  })

  it('shows a single Close button and calls onClose in read-only mode', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic()} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} onClose={onClose} readOnly />)

    expect(screen.queryByRole('button', { name: 'Mark Discussed' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows a pencil next to the title and themes only when editable', () => {
    const { rerender } = render(<TopicModal topic={makeTopic()} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Edit title' })).not.toBeInTheDocument()

    rerender(<TopicModal topic={makeTopic()} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} onSave={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Edit title' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit themes' })).toBeInTheDocument()

    rerender(<TopicModal topic={makeTopic()} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} onSave={vi.fn()} readOnly onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Edit title' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit themes' })).not.toBeInTheDocument()
  })

  it('always shows the notes as an input, even when there are no notes, with no notes-level Save or Cancel', () => {
    render(<TopicModal topic={makeTopic({ description: null })} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} onSave={vi.fn()} />)
    expect(screen.getByText('Notes')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Notes from the discussion…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it('saves edited notes when Mark Discussed is clicked, then marks the topic discussed', async () => {
    const onSave = vi.fn().mockResolvedValue(true)
    const onMarkDiscussed = vi.fn()
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic()} onMarkDiscussed={onMarkDiscussed} onSkip={vi.fn()} onSave={onSave} />)

    const notes = screen.getByDisplayValue('A sci-fi epic.')
    await user.clear(notes)
    await user.type(notes, 'Compare with the film')
    await user.click(screen.getByRole('button', { name: 'Mark Discussed' }))

    await waitFor(() => expect(onSave).toHaveBeenCalledWith('topic-1', expect.objectContaining({ description: 'Compare with the film' })))
    expect(onMarkDiscussed).toHaveBeenCalledWith(expect.objectContaining({ description: 'Compare with the film' }))
  })

  it('saves edited notes when Skip is clicked', async () => {
    const onSave = vi.fn().mockResolvedValue(true)
    const onSkip = vi.fn()
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic({ description: null })} onMarkDiscussed={vi.fn()} onSkip={onSkip} onSave={onSave} />)

    await user.type(screen.getByPlaceholderText('Notes from the discussion…'), 'Ask about the ending')
    await user.click(screen.getByRole('button', { name: 'Skip' }))

    await waitFor(() => expect(onSave).toHaveBeenCalledWith('topic-1', expect.objectContaining({ description: 'Ask about the ending' })))
    expect(onSkip).toHaveBeenCalledWith(expect.objectContaining({ description: 'Ask about the ending' }))
  })

  it('does not save when the notes are unchanged', async () => {
    const onSave = vi.fn().mockResolvedValue(true)
    const onSkip = vi.fn()
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic()} onMarkDiscussed={vi.fn()} onSkip={onSkip} onSave={onSave} />)

    await user.click(screen.getByRole('button', { name: 'Skip' }))

    expect(onSave).not.toHaveBeenCalled()
    expect(onSkip).toHaveBeenCalledOnce()
  })

  it('does not act and shows an error when saving the notes fails', async () => {
    const onSave = vi.fn().mockResolvedValue(false)
    const onMarkDiscussed = vi.fn()
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic()} onMarkDiscussed={onMarkDiscussed} onSkip={vi.fn()} onSave={onSave} />)

    await user.type(screen.getByDisplayValue('A sci-fi epic.'), ' More')
    await user.click(screen.getByRole('button', { name: 'Mark Discussed' }))

    expect(await screen.findByText("Couldn't save notes. Try again.")).toBeInTheDocument()
    expect(onMarkDiscussed).not.toHaveBeenCalled()
  })

  it('edits the title and link together and saves them, carrying the themes over', async () => {
    const onSave = vi.fn().mockResolvedValue(true)
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic({ themeIds: ['t1'] })} chapterThemes={chapterThemes} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} onSave={onSave} />)

    await user.click(screen.getByRole('button', { name: 'Edit title' }))
    expect(screen.getByDisplayValue('Dune')).toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Link (optional)'), 'https://example.com')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(onSave).toHaveBeenCalledWith('topic-1', expect.objectContaining({
      title: 'Dune',
      url: 'https://example.com',
      themes: [{ id: 't1', name: 'Sci-Fi' }],
    })))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit title' })).toBeInTheDocument())
  })

  it('shows the theme editor when editing themes, and Cancel returns to the text', async () => {
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic({ themeIds: ['t1'] })} chapterThemes={chapterThemes} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} onSave={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Edit themes' }))
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit themes' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Edit themes' })).toBeInTheDocument()
  })

  it('stays in edit mode when saving a field fails', async () => {
    const onSave = vi.fn().mockResolvedValue(false)
    const user = userEvent.setup()
    render(<TopicModal topic={makeTopic()} onMarkDiscussed={vi.fn()} onSkip={vi.fn()} onSave={onSave} />)

    await user.click(screen.getByRole('button', { name: 'Edit title' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
  })
})
