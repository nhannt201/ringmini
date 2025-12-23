import React, { useState, useEffect } from 'react'
import api from '@/api'

export default function SettingsPage(){
  const [tpl, setTpl] = useState('')
  const [resultLimit, setResultLimit] = useState(5)
  const [score, setScore] = useState(0.05)
  const [semanticThreshold, setSemanticThreshold] = useState(0.35)
  const [semanticPrompThreshold, setSemanticPrompThreshold] = useState(0.35)
  const [semanticBatchSize, setSemanticBatchSize] = useState(64)
  const [semanticContentThreshold, setSemanticContentThreshold] = useState(0.35)
  const [semanticRequireContentMatch, setSemanticRequireContentMatch] = useState(false)
  const [model, setModel] = useState('gemma3:270m-it-qat')
  const [modelSecondary, setModelSecondary] = useState('')
  const [modelSwitchThreshold, setModelSwitchThreshold] = useState(5)
  const [noResultsMessage, setNoResultsMessage] = useState('')
  const [prompFallbackEnabled, setPrompFallbackEnabled] = useState(false)
  const [prompFallbackMessage, setPrompFallbackMessage] = useState('')
  const [prompModel, setPrompModel] = useState('')
  const [prompTemplate, setPrompTemplate] = useState('')
  const [maxQuestionLength, setMaxQuestionLength] = useState(500)
  const [collections, setCollections] = useState<any[]>([])
  const [publicPrimaryCollection, setPublicPrimaryCollection] = useState<string | null>(null)

  useEffect(()=>{ (async ()=>{
    try{
      const r = await api.get('/chat/settings')
      const d = r.data || {}
      setTpl(d.template || '')
      setResultLimit(d.result_limit ?? d.top_k ?? 5)
      setScore(d.score_threshold || d.scoreThreshold || 0.05)
      setSemanticThreshold(d.semantic_threshold ?? d.semanticThreshold ?? 0.35)
      setSemanticPrompThreshold(d.semantic_promp_threshold ?? d.semanticPrompThreshold ?? d.semantic_threshold ?? d.semanticThreshold ?? 0.35)
      setSemanticBatchSize(d.semantic_batch_size ?? d.semanticBatchSize ?? 64)
      setSemanticContentThreshold(d.semantic_content_threshold ?? d.semanticContentThreshold ?? d.semantic_threshold ?? d.semanticThreshold ?? 0.35)
      setSemanticRequireContentMatch(Boolean(d.semantic_require_content_match ?? d.semanticRequireContentMatch ?? false))
      setModel(d.model || 'gemma3:270m-it-qat')
      setModelSecondary(d.model_secondary || d.modelSecondary || '')
      setModelSwitchThreshold(d.model_switch_threshold ?? d.modelSwitchThreshold ?? 5)
      setNoResultsMessage(d.no_results_message || d.noResultsMessage || '')
      setPrompFallbackEnabled(Boolean(d.promp_fallback_enabled ?? d.prompFallbackEnabled ?? false))
      setPrompFallbackMessage(d.promp_fallback_message || d.prompFallbackMessage || '')
      setPrompModel(d.promp_model || d.prompModel || '')
      setPrompTemplate(d.promp_template || d.prompTemplate || '')
      setMaxQuestionLength(d.max_question_length || d.maxQuestionLength || 500)
      setPublicPrimaryCollection(d.public_primary_collection ?? d.publicPrimaryCollection ?? null)
    }catch(e){}
  })() }, [])

  useEffect(()=>{ (async ()=>{
    try{
      const r = await api.get('/collections')
      setCollections(r.data || [])
    }catch(e){}
  })() }, [])

  async function save(){
    try{
      await api.post('/chat/settings', { template: tpl, result_limit: Number(resultLimit), score_threshold: Number(score), semantic_threshold: Number(semanticThreshold), semantic_content_threshold: Number(semanticContentThreshold), semantic_promp_threshold: Number(semanticPrompThreshold), semantic_batch_size: Number(semanticBatchSize), semantic_require_content_match: semanticRequireContentMatch ? 1 : 0, model, model_secondary: modelSecondary, model_switch_threshold: Number(modelSwitchThreshold), max_question_length: Number(maxQuestionLength), no_results_message: noResultsMessage, public_primary_collection: publicPrimaryCollection, promp_fallback_enabled: prompFallbackEnabled ? 1 : 0, promp_fallback_message: prompFallbackMessage || null, promp_model: prompModel || null, promp_template: prompTemplate || null })
      alert('Saved')
    }catch(e:any){ alert('Save failed: ' + (e?.response?.data?.error || e.message)) }
  }

  return (
    <div>
      <h3>Cài đặt Chat</h3>
      <div style={{marginBottom:8}}>
        <div>Mô hình</div>
        <input value={model} onChange={e=>setModel(e.target.value)} style={{width:420}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Mô hình khi nhiều kết quả (model thứ 2)</div>
        <input value={modelSecondary} onChange={e=>setModelSecondary(e.target.value)} placeholder="(để trống để không đổi)" style={{width:420}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Ngưỡng số kết quả để chuyển sang model thứ 2</div>
        <input type="number" value={modelSwitchThreshold} onChange={e=>setModelSwitchThreshold(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Giới hạn kết quả (số mục tối đa trả về, mặc định)</div>
        <div style={{fontSize:12,color:'#666'}}>Số mục tối đa được sử dụng làm nguồn để tóm tắt (server-side)</div>
        <input type="number" value={resultLimit} onChange={e=>setResultLimit(Number(e.target.value)||1)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Ngưỡng tin cậy (mặc định)</div>
        <div style={{fontSize:12,color:'#666'}}>Ngưỡng điểm tìm kiếm (confidence) dùng để lọc kết quả ít liên quan trước khi tóm tắt</div>
        <input type="number" step="0.01" value={score} onChange={e=>setScore(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Ngưỡng liên quan (so sánh với trường câu hỏi `question`)</div>
        <div style={{fontSize:12,color:'#666'}}>Mức độ liên quan đến câu hỏi người dùng — giá trị 0-1, càng cao càng khắt khe</div>
        <input type="number" step="0.01" value={semanticThreshold} onChange={e=>setSemanticThreshold(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Ngưỡng liên quan cho câu hỏi PROMP</div>
        <div style={{fontSize:12,color:'#666'}}>Ngưỡng dùng khi nội dung bắt đầu bằng [PROMP] — so sánh với `title`/`question`. Giá trị 0-1.</div>
        <input type="number" step="0.01" value={semanticPrompThreshold} onChange={e=>setSemanticPrompThreshold(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Kích thước batch cho semantic (semantic_batch_size, mặc định)</div>
        <input type="number" value={semanticBatchSize} onChange={e=>setSemanticBatchSize(Number(e.target.value)||1)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Ngưỡng liên quan cho câu trả lời (so sánh với trường nội dung `content`)</div>
        <div style={{fontSize:12,color:'#666'}}>Mức độ liên quan giữa câu hỏi người dùng và nội dung đáp án — giá trị 0-1</div>
        <input type="number" step="0.01" value={semanticContentThreshold} onChange={e=>setSemanticContentThreshold(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <label>
          <input type="checkbox" checked={semanticRequireContentMatch} onChange={e=>setSemanticRequireContentMatch(Boolean(e.target.checked))} />{' '}
          Bật lọc hai lớp: yêu cầu nội dung (`content`) cũng phải liên quan
        </label>
      </div>
      <div style={{marginBottom:8}}>
        <div>Mẫu Prompt</div>
        <textarea value={tpl} onChange={e=>setTpl(e.target.value)} style={{width:600,height:220}} />
      </div>
      <div style={{marginBottom:8}}>
        <div style={{fontSize:12,color:'#666'}}>Mẫu prompt được chèn vào phía sau quy tắc (guard) để đưa dữ liệu đầu vào cho LLM. Giữ các placeholder [USER_QUESTIONS] và [QDRANT_RESULTS].</div>
      </div>
      <div style={{marginBottom:8}}>
        <div>Thông điệp khi không có kết quả</div>
        <textarea value={noResultsMessage} onChange={e=>setNoResultsMessage(e.target.value)} style={{width:600,height:80}} />
      </div>
      <div style={{marginBottom:8}}>
      </div>
      <div style={{marginBottom:8}}>
        <label>
          <input type="checkbox" checked={prompFallbackEnabled} onChange={e=>setPrompFallbackEnabled(Boolean(e.target.checked))} />{' '}
          Khi không tìm thấy kết quả: gửi 1 thông điệp tạm thời và tiếp tục gửi PROMP trực tiếp xuống LLM
        </label>
      </div>
      <div style={{marginBottom:8}}>
        <div>Tin nhắn tạm thời hiển thị cho người dùng trước khi gọi LLM</div>
        <textarea value={prompFallbackMessage} onChange={e=>setPrompFallbackMessage(e.target.value)} style={{width:600,height:80}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Tên mô hình cho PROMP trực tiếp</div>
        <input value={prompModel} onChange={e=>setPrompModel(e.target.value)} style={{width:420}} placeholder="ví dụ: gemma3:270m-it-qat" />
      </div>
      <div style={{marginBottom:8}}>
        <div>Mẫu PROMP trực tiếp (PROMP) — sẽ được gửi xuống LLM không kèm guard/template</div>
        <div style={{fontSize:12,color:'#666'}}>Sử dụng placeholder [USER_QUESTIONS] để chèn câu hỏi người dùng.</div>
        <textarea value={prompTemplate} onChange={e=>setPrompTemplate(e.target.value)} style={{width:600,height:120}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Độ dài tối đa của câu hỏi (ký tự)</div>
        <input type="number" value={maxQuestionLength} onChange={e=>setMaxQuestionLength(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <div style={{fontSize:12,color:'#666'}}>Giới hạn ký tự cho câu hỏi người dùng để tránh rò rỉ nội dung quá dài vào prompt.</div>
      </div>
      <div style={{marginBottom:8}}>
        <div>Bộ sưu tập mặc định cho Public Chat</div>
        <select value={publicPrimaryCollection ?? ''} onChange={e=>setPublicPrimaryCollection(e.target.value || null)}>
          <option value=''>-- mặc định --</option>
          <option value='all'>Tìm kiếm tất cả bộ sưu tập (all)</option>
          {collections.map(c=> (<option key={c.id} value={c.type}>{c.name} — {c.type}</option>))}
        </select>
      </div>
      <div>
        <button onClick={save}>Lưu</button>
      </div>
    </div>
  )
}
