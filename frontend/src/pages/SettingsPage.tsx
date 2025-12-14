import React, { useState, useEffect } from 'react'
import api from '@/api'

export default function SettingsPage(){
  const [tpl, setTpl] = useState('')
  const [topK, setTopK] = useState(5)
  const [score, setScore] = useState(0.05)
  const [model, setModel] = useState('gemma3:270m-it-qat')
  const [noResultsMessage, setNoResultsMessage] = useState('')
  const [maxQuestionLength, setMaxQuestionLength] = useState(500)

  useEffect(()=>{ (async ()=>{
    try{
      const r = await api.get('/chat/settings')
      const d = r.data || {}
      setTpl(d.template || '')
      setTopK(d.top_k || 5)
      setScore(d.score_threshold || d.scoreThreshold || 0.05)
      setModel(d.model || 'gemma3:270m-it-qat')
      setNoResultsMessage(d.no_results_message || d.noResultsMessage || '')
      setMaxQuestionLength(d.max_question_length || d.maxQuestionLength || 500)
    }catch(e){}
  })() }, [])

  async function save(){
    try{
      await api.post('/chat/settings', { template: tpl, top_k: Number(topK), score_threshold: Number(score), model, max_question_length: Number(maxQuestionLength), no_results_message: noResultsMessage })
      alert('Saved')
    }catch(e:any){ alert('Save failed: ' + (e?.response?.data?.error || e.message)) }
  }

  return (
    <div>
      <h3>Chat Settings</h3>
      <div style={{marginBottom:8}}>
        <div>Model</div>
        <input value={model} onChange={e=>setModel(e.target.value)} style={{width:420}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Top K (default)</div>
        <input type="number" value={topK} onChange={e=>setTopK(Number(e.target.value)||1)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Confidence threshold (default)</div>
        <input type="number" step="0.01" value={score} onChange={e=>setScore(Number(e.target.value)||0)} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Prompt Template</div>
        <textarea value={tpl} onChange={e=>setTpl(e.target.value)} style={{width:600,height:220}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Message when no results</div>
        <textarea value={noResultsMessage} onChange={e=>setNoResultsMessage(e.target.value)} style={{width:600,height:80}} />
      </div>
      <div style={{marginBottom:8}}>
        <div>Max user question length (chars)</div>
        <input type="number" value={maxQuestionLength} onChange={e=>setMaxQuestionLength(Number(e.target.value)||0)} />
      </div>
      <div>
        <button onClick={save}>Save</button>
      </div>
    </div>
  )
}
