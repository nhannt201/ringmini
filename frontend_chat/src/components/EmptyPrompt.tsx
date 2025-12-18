import React, { useEffect, useState } from 'react'
import Logo from './Logo'
import PromptInput from './PromptInput'
import Chip from './Chip'

export default function EmptyPrompt({ input, setInput, onSend, loading, maxQuestionLength }:
  { input: string, setInput: (s: string) => void, onSend: (override?: string) => void, loading: boolean, maxQuestionLength: number }) {

  const [examples, setExamples] = useState<string[]>([
    'Vì sao có tên Nhẫn Nhỏ?',
    'Bạn có thể làm gì?',
  ])

  useEffect(()=>{ (async ()=>{
    try{
      const r = await fetch('/api/public/sample_questions')
      if (r.ok) {
        const data = await r.json()
        if (Array.isArray(data) && data.length>0) setExamples(data.map((d:any)=>String(d.question || d)))
      }
    }catch(e){}
  })() }, [])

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
            Một bản sao kỹ thuật số. Chọn câu hỏi có sẵn hoặc nhập câu hỏi để bắt đầu.
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', width: '100%', maxWidth: 920, marginTop: 6 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {examples.map((ex, idx) => (
              <Chip key={idx} className="example-chip show" onClick={() => onSend(ex)}>{ex}</Chip>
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
