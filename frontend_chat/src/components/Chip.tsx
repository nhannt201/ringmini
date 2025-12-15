import React from 'react'
import './Chip.css'

type Props = {
  children: React.ReactNode
  className?: string
  onClick?: () => void
}

export default function Chip({ children, className = '', onClick }: Props){
  const title = typeof children === 'string' ? children : undefined
  return (
    <button title={title} aria-label={title} className={"chip-component " + className} onClick={onClick} type="button">
      <span className="chip-label">{children}</span>
    </button>
  )
}
