import React, { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import useCollectionStore from '@/stores/collectionStore'
import useCategoryStore from '@/stores/categoryStore'
import api from '@/api'
import { toast } from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'

const DRAFT_KEY = 'create_content_draft'

export default function CreateContentPage(){
  const selected = useCollectionStore((s:any) => s.selected)
  const qc = useQueryClient()
  const navigate = useNavigate()

  const { data: categories } = useQuery({
    queryKey: ['categories', selected?.id || 'none'],
    enabled: !!selected?.id,
    queryFn: async ()=>{
      const r = await api.get('/categories', { params: { collectionId: selected?.id } })
      return r.data as any[]
    }
  })

  const TITLE_MAX = 120
  const QUESTION_MAX = 120
  const CONTEXT_MAX = 2000
  const ANSWER_MAX = 4000
  const catSelectedId = useCategoryStore((s:any) => s.selectedId)

  const [form, setForm] = useState({ title: '', question: '', context: '', answer: '', category_id: '' as any })

  // load draft
  useEffect(()=>{
    try{
      const raw = localStorage.getItem(DRAFT_KEY) || null
      if (raw) {
        const parsed = JSON.parse(raw)
        // migrate older shape if needed
        if (parsed && parsed.title) {
          const migrated = {
            title: parsed.title || '',
            question: parsed.question || '',
            context: parsed.context || parsed.contexts?.[0] || '',
            answer: parsed.answer || (Array.isArray(parsed.contents) ? parsed.contents[0] : parsed.content) || '',
            category_id: parsed.category_id || ''
          }
          setForm(migrated)
        }
      }
    }catch{}
  }, [])

  // when categories load, if no category in form, set default from category store or first category
  useEffect(()=>{
    if (!form.category_id) {
      if (catSelectedId) {
        try{ setForm(f=>({ ...f, category_id: catSelectedId })) }catch{}
      } else if (Array.isArray(categories) && categories.length>0) {
        setForm(f=>({ ...f, category_id: String(categories[0].id) }))
      }
    }
  }, [categories, catSelectedId])

  useEffect(()=>{
    try{ localStorage.setItem(DRAFT_KEY, JSON.stringify(form)) }catch{}
  }, [form])

  const [creatingLocal, setCreatingLocal] = useState(false)
  const creating = creatingLocal

  async function handleCreate(){
    if (creating) return
    setCreatingLocal(true)
    try{
      const title = String(form.title || '').trim()
      const question = String(form.question || '').trim()
      const context = String(form.context || '').trim()
      const answer = String(form.answer || '').trim()
      if (!title || !question || !form.category_id || !answer) { toast.error('Cần tiêu đề, câu hỏi, danh mục và câu trả lời'); setCreatingLocal(false); return }
      // single content create
      await api.post('/contents', { collection_id: selected.id, category_id: form.category_id, title, question, context, content: answer })
      qc.invalidateQueries({ queryKey:['contents', selected?.id || 'none'] })
      localStorage.removeItem(DRAFT_KEY)
      toast.success('Tạo nội dung xong')
      navigate('/contents')
    }catch(e:any){
      toast.error(e?.response?.data?.error || 'Tạo thất bại')
    }finally{ setCreatingLocal(false) }
  }

  if (!selected) return <div><h3>Tạo nội dung</h3><div>Chưa chọn bộ sưu tập</div></div>

  return (
    <div>
      <div style={{marginTop:8,maxWidth:1000,marginLeft:'auto',marginRight:'auto',padding:'0 12px',boxSizing:'border-box'}}>
        <h3 style={{marginTop:0}}>Tạo nội dung</h3>
        <div>Bộ sưu tập đã chọn: <strong>{selected.name}</strong></div>
        <div style={{display:'flex',flexDirection:'column',gap:8,marginBottom:8}}>
          <div style={{width:'100%',marginTop:8}}>
            <input placeholder="Tiêu đề" value={form.title} maxLength={TITLE_MAX} onChange={e=>setForm({...form, title: e.target.value.slice(0,TITLE_MAX)})} style={{width:'100%'}} />
            <div style={{fontSize:12,color:'#666',textAlign:'right'}}>{form.title.length}/{TITLE_MAX}</div>
          </div>
          <div style={{width:'100%'}}>
            <input placeholder="Câu hỏi" value={form.question} maxLength={QUESTION_MAX} onChange={e=>setForm({...form, question: e.target.value.slice(0,QUESTION_MAX)})} style={{width:'100%'}} />
            <div style={{fontSize:12,color:'#666',textAlign:'right'}}>{form.question.length}/{QUESTION_MAX}</div>
          </div>
          <div style={{width:'100%'}}>
            <select value={form.category_id} onChange={e=>setForm({...form, category_id: e.target.value})} style={{width:'100%'}}>
              <option value="">-- Chọn danh mục --</option>
              {categories?.map((c:any)=> <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
          </div>
        </div>

        <div>
          <div style={{marginBottom:8}}>
            <textarea placeholder="Bối cảnh (tùy chọn)" value={form.context} maxLength={CONTEXT_MAX} onChange={e=>setForm(f=>({ ...f, context: e.target.value.slice(0,CONTEXT_MAX) }))} style={{width:'100%',height:100,resize:'vertical',minWidth:0}} rows={4} />
            <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:6}}>
              <div style={{fontSize:12,color:'#666'}}>{String(form.context || '').length}/{CONTEXT_MAX}</div>
            </div>
          </div>

          <div style={{marginBottom:8}}>
            <textarea placeholder="Câu trả lời" value={form.answer} maxLength={ANSWER_MAX} onChange={e=>setForm(f=>({ ...f, answer: e.target.value.slice(0,ANSWER_MAX) }))} style={{width:'100%',height:160,resize:'vertical',minWidth:0}} rows={6} />
            <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:6}}>
              <div style={{fontSize:12,color:'#666'}}>{String(form.answer || '').length}/{ANSWER_MAX}</div>
            </div>
          </div>
        </div>

        <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
          <button onClick={()=>navigate('/contents')} disabled={creating}>Hủy</button>
          <button
            disabled={
              creating || !form.title || !form.question || !form.category_id || !(String(form.answer || '').trim().length>0)
            }
            onClick={handleCreate}
          >{creating ? 'Đang tạo...' : 'Tạo'}</button>
        </div>
      </div>
    </div>
  )
}
