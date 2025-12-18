import React, { KeyboardEvent } from 'react'
import './PromptInput.css'
import { ArrowRight, Loader } from 'lucide-react'

type Props = {
  value: string
  setValue: (s: string) => void
  onSend: (override?: string) => void
  loading?: boolean
  maxQuestionLength?: number
  placeholder?: string
  inputRef?: React.RefObject<HTMLTextAreaElement>
}

export default function PromptInput({ value, setValue, onSend, loading = false, maxQuestionLength = 200, placeholder = 'Hỏi Ringmini', inputRef }: Props){
  const trimmed = (value || '').trim()
  // show send button when there's text or when loading (loader replaces icon)
  const showSend = !!trimmed || loading

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!loading && trimmed && !(trimmed.length > (maxQuestionLength || 200))) onSend()
    }
  }

  // sample suggestion logic removed; suggestions are handled in Chat.tsx above the prompt

  return (
    <div className={`prompt-input ${loading ? 'disabled' : ''}`}>
      <textarea
        className="prompt-textarea"
        placeholder={placeholder}
        ref={inputRef}
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={loading}
        aria-label={placeholder}
      />

      <button
        type="button"
        className={`prompt-send ${showSend ? 'visible' : ''} ${loading ? 'loading' : ''}`}
        onClick={() => onSend()}
        disabled={!trimmed || loading}
        aria-hidden={!showSend}
        title={showSend ? 'Gửi' : ''}
      >
        {loading ? <Loader size={18} className="spin" /> : <ArrowRight size={18} />}
      </button>
    </div>
  )
}
