import React from 'react'

type ModalProps = {
  title?: React.ReactNode
  children?: React.ReactNode
  footer?: React.ReactNode
  onClose?: () => void
  width?: string | number
}

export default function Modal({ title, children, footer, onClose, width = 420 }: ModalProps){
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" style={{ minWidth: typeof width === 'number' ? `${width}px` : width }} onClick={e=>e.stopPropagation()}>
        <div className="modal-header">
          {title ? <div className="modal-title">{title}</div> : <div />}
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  )
}
