import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemberActionsMenu } from '../MemberActionsMenu'

describe('MemberActionsMenu', () => {
  it('opens a menu of actions when the trigger is clicked', async () => {
    const user = userEvent.setup()
    render(<MemberActionsMenu actions={[{ label: 'Make admin', onSelect: vi.fn() }]} />)

    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Member actions' }))
    expect(screen.getByRole('menuitem', { name: 'Make admin' })).toBeInTheDocument()
  })

  it('runs the selected action and closes the menu', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<MemberActionsMenu actions={[{ label: 'Make admin', onSelect }]} />)

    await user.click(screen.getByRole('button', { name: 'Member actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make admin' }))

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('closes when clicking outside or pressing Escape', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <span>outside</span>
        <MemberActionsMenu actions={[{ label: 'Edit', onSelect: vi.fn() }]} />
      </div>
    )

    await user.click(screen.getByRole('button', { name: 'Member actions' }))
    await user.click(screen.getByText('outside'))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Member actions' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('disables the trigger when disabled', () => {
    render(<MemberActionsMenu actions={[{ label: 'Edit', onSelect: vi.fn() }]} disabled />)
    expect(screen.getByRole('button', { name: 'Member actions' })).toBeDisabled()
  })
})
