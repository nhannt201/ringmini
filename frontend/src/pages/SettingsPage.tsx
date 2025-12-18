import React, { useState, useEffect } from 'react'
import api from '@/api'

export default function SettingsPage(){
  const [tpl, setTpl] = useState('')
  const [resultLimit, setResultLimit] = useState(5)
  const [score, setScore] = useState(0.05)
  const [model, setModel] = useState('gemma3:270m-it-qat')
  const [modelSecondary, setModelSecondary] = useState('')
  const [modelSwitchThreshold, setModelSwitchThreshold] = useState(5)
  const [noResultsMessage, setNoResultsMessage] = useState('')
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
      setModel(d.model || 'gemma3:270m-it-qat')
      setModelSecondary(d.model_secondary || d.modelSecondary || '')
      setModelSwitchThreshold(d.model_switch_threshold ?? d.modelSwitchThreshold ?? 5)
      setNoResultsMessage(d.no_results_message || d.noResultsMessage || '')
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
      await api.post('/chat/settings', { template: tpl, result_limit: Number(resultLimit), score_threshold: Number(score), model, model_secondary: modelSecondary, model_switch_threshold: Number(modelSwitchThreshold), max_question_length: Number(maxQuestionLength), no_results_message: noResultsMessage, public_primary_collection: publicPrimaryCollection })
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
        <input type="number" value={resultLimit} onChange={e=>setResultLimit(Number(e.target.value)||1)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Ngưỡng tin cậy (mặc định)</div>
        <input type="number" step="0.01" value={score} onChange={e=>setScore(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Mẫu Prompt</div>
        <textarea value={tpl} onChange={e=>setTpl(e.target.value)} style={{width:600,height:220}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Thông điệp khi không có kết quả</div>
        <textarea value={noResultsMessage} onChange={e=>setNoResultsMessage(e.target.value)} style={{width:600,height:80}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Độ dài tối đa của câu hỏi (ký tự)</div>
        <input type="number" value={maxQuestionLength} onChange={e=>setMaxQuestionLength(Number(e.target.value)||0)} />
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
