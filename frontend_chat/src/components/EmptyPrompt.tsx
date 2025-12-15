import React from 'react'
import Logo from './Logo'
import PromptInput from './PromptInput'

export default function EmptyPrompt({ input, setInput, onSend, loading, maxQuestionLength }:
  { input: string, setInput: (s: string) => void, onSend: () => void, loading: boolean, maxQuestionLength: number }) {

  const examples = [
    'Tại sao bạn có tên Nhẫn Nhỏ?',
    'Bạn có thể làm những gì?',
    'Ai là người sáng lập của bạn?',
  ]

  return (
    <div className="chat-shell empty">
      <div style={{ textAlign: 'center', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 220, height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Logo size={220} />
          </div>
          <div style={{ fontSize: 28, fontWeight: 800 }}>
            Xin chào — tôi là Nhẫn Nhỏ
          </div>
          <div style={{ fontSize: 16, color: '#666', maxWidth: 720 }}>
            Phiên bản thu gọn của Nhẫn, chắt lọc kiến thức cốt lõi để dễ hiểu và dễ dùng.

          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', width: '100%', maxWidth: 920, marginTop: 6 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {examples.map((ex, idx) => (
              <button key={idx} className="chip" onClick={() => setInput(ex)} style={{ cursor: 'pointer' }}>{ex}</button>
            ))}
          </div>

          <div style={{ width: '100%', display: 'flex', gap: 8, justifyContent: 'center', marginTop: 6 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <PromptInput value={input} setValue={setInput} onSend={onSend} loading={loading} maxQuestionLength={maxQuestionLength} placeholder="Hỏi Nhẫn Nhỏ" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
