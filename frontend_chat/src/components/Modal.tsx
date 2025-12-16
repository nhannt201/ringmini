import React from 'react'
import { createPortal } from 'react-dom'

type ModalProps = {
  title?: React.ReactNode
  children?: React.ReactNode
  footer?: React.ReactNode
  onClose?: () => void
  width?: string | number
}

function ModalInner({ title, children, footer, onClose, width = 420 }: ModalProps){
  React.useEffect(() => {
    try {
      document.body.classList.add('modal-open')
    } catch {}
    return () => {
      try { document.body.classList.remove('modal-open') } catch {}
    }
  }, [])

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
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

export default function Modal(props: ModalProps){
  if (typeof document === 'undefined') return <ModalInner {...props} />
  return (createPortal as any)(<ModalInner {...props} />, document.body)
}
