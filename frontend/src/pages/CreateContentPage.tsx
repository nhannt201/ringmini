import React, { useEffect, useState } from 'react'
import { Trash2, Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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

  const TITLE_MAX = 90
  const CONTENT_MAX = 900
  const catSelectedId = useCategoryStore((s:any) => s.selectedId)

  const [form, setForm] = useState({ title: '', contents: [''], category_id: '' as any })

  // load draft
  useEffect(()=>{
    try{
      const raw = localStorage.getItem(DRAFT_KEY) || null
      if (raw) {
        const parsed = JSON.parse(raw)
        // migrate older shape if needed
        if (parsed && parsed.title) setForm({ title: parsed.title, contents: parsed.contents || [parsed.content || ''], category_id: parsed.category_id || '' })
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

  function updateContentAt(i:number, v:string){
    setForm(f=>({ ...f, contents: f.contents.map((c,idx)=> idx===i? v : c) }))
  }
  function addContent(){ setForm(f=>({ ...f, contents: [...f.contents, ''] })) }
  function removeContent(i:number){ setForm(f=>({ ...f, contents: f.contents.filter((_,idx)=>idx!==i) })) }

  async function handleCreate(){
    if (creating) return
    setCreatingLocal(true)
    try{
      const contents = (form.contents || []).map((c:any)=> String(c || '').trim()).filter(Boolean)
      if (!form.title || !form.category_id || contents.length===0) { toast.error('Cần tiêu đề, danh mục và ít nhất 1 nội dung'); return }
      // create multiple content items (one per textarea)
      const promises = contents.map(c => api.post('/contents', { collection_id: selected.id, category_id: form.category_id, title: form.title, content: c }))
      await Promise.all(promises)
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
            <select value={form.category_id} onChange={e=>setForm({...form, category_id: e.target.value})} style={{width:'100%'}}>
              <option value="">-- Chọn danh mục --</option>
              {categories?.map((c:any)=> <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
          </div>
        </div>

        <div>
          {(form.contents || []).map((c:string, idx:number)=> (
            <div key={idx} style={{marginBottom:8}}>
              <textarea placeholder={`Nội dung ${idx+1}`} value={c} maxLength={CONTENT_MAX} onChange={e=>updateContentAt(idx, e.target.value)} style={{width:'100%',height:60,resize:'vertical',minWidth:0}} rows={3} />
              <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:8,marginTop:6}}>
                <div style={{fontSize:12,color:'#666'}}>{String(c || '').length}/{CONTENT_MAX}</div>
                {form.contents.length>1 && (
                  <button onClick={()=>removeContent(idx)} title="Xóa" style={{border:'none',background:'transparent',padding:6,display:'inline-flex',alignItems:'center',justifyContent:'center',cursor:'pointer'}}>
                    <Trash2 color="#c0392b" size={16} />
                  </button>
                )}
              </div>
            </div>
          ))}
          <div style={{marginBottom:6}}>
            <button onClick={addContent} style={{display:'inline-flex',alignItems:'center',gap:6}}><Plus size={16} /> Thêm nội dung</button>
          </div>
        </div>

        <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
          <button onClick={()=>navigate('/contents')} disabled={creating}>Hủy</button>
          <button
            disabled={
              creating || !form.title || !form.category_id || !((form.contents || []).some((c:any)=>(String(c||'').trim().length>0)))
            }
            onClick={handleCreate}
          >{creating ? 'Đang tạo...' : 'Tạo'}</button>
        </div>
      </div>
    </div>
  )
}
