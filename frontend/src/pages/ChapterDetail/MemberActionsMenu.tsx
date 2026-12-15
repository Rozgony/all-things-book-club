import { useEffect, useRef, useState } from 'react'

export interface MemberAction {
	label: string
	onSelect: () => void
	danger?: boolean
}

interface MemberActionsMenuProps {
	actions: MemberAction[]
	disabled?: boolean
}

export function MemberActionsMenu({ actions, disabled = false }: MemberActionsMenuProps) {
	const [open, setOpen] = useState(false)
	const menuRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (!open) return
		const handlePointerDown = (e: MouseEvent) => {
			if (!menuRef.current?.contains(e.target as Node)) setOpen(false)
		}
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setOpen(false)
		}
		document.addEventListener('mousedown', handlePointerDown)
		document.addEventListener('keydown', handleKeyDown)
		return () => {
			document.removeEventListener('mousedown', handlePointerDown)
			document.removeEventListener('keydown', handleKeyDown)
		}
	}, [open])

	return (
		<div ref={menuRef} className="relative">
			<button
				onClick={() => setOpen(o => !o)}
				disabled={disabled}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label="Member actions"
				className="text-xs px-2 py-1 text-stone-muted border border-warm-border rounded hover:bg-cream transition-colors disabled:opacity-50"
			>
				⋯
			</button>
			{open && (
				<div role="menu" className="absolute right-0 mt-1 z-10 min-w-[9rem] bg-white border border-warm-border rounded py-1" style={{ boxShadow: 'var(--shadow)' }}>
					{actions.map(action => (
						<button
							key={action.label}
							role="menuitem"
							onClick={() => {
								setOpen(false)
								action.onSelect()
							}}
							className={`block w-full text-left px-3 py-1.5 text-sm hover:bg-cream transition-colors ${action.danger ? 'text-alert' : 'text-stone'}`}
						>
							{action.label}
						</button>
					))}
				</div>
			)}
		</div>
	)
}
