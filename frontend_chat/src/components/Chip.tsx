import React from 'react'
import './Chip.css'

type Props = {
  children: React.ReactNode
  className?: string
  onClick?: React.MouseEventHandler<HTMLButtonElement>
  style?: React.CSSProperties
  badge?: React.ReactNode
}

export default function Chip({ children, className = '', onClick, style, badge }: Props){
  const title = typeof children === 'string' ? children : undefined
  return (
    <button title={title} aria-label={title} className={"chip-component " + className} onClick={onClick} type="button" style={style}>
      <span className="chip-label">{children}</span>
      {badge ? <span className="chip-badge">{badge}</span> : null}
    </button>
  )
}
