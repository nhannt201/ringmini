import React, { useEffect, useState } from 'react'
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

  const [form, setForm] = useState({ title: '', content: '', category_id: '', keywords: '' })
  const CONTENT_MAX = 5000
  const catSelectedId = useCategoryStore((s:any) => s.selectedId)


  // load draft
  useEffect(()=>{
    try{
      const raw = localStorage.getItem(DRAFT_KEY) || null
      if (raw) setForm(JSON.parse(raw))
    }catch{}
  }, [])

  // when categories load, if no category in form, set default from category store or first category
  useEffect(()=>{
    if (!form.category_id) {
      if (catSelectedId) {
        // try resolve selected id into actual option
        try{ setForm(f=>({ ...f, category_id: catSelectedId })) }catch{}
      } else if (Array.isArray(categories) && categories.length>0) {
        setForm(f=>({ ...f, category_id: String(categories[0].id) }))
      }
    }
  }, [categories, catSelectedId])

  useEffect(()=>{
    try{ localStorage.setItem(DRAFT_KEY, JSON.stringify(form)) }catch{}
  }, [form])

  const createMut = useMutation({
    mutationFn: async (payload:any)=>{
      const r = await api.post('/contents', payload)
      return r.data
    },
    onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['contents', selected?.id || 'none'] }); toast.success('Tạo nội dung xong'); localStorage.removeItem(DRAFT_KEY); navigate('/contents') },
    onError: (e:any)=>{ toast.error(e?.response?.data?.error || 'Tạo thất bại') }
  })

  const [creatingLocal, setCreatingLocal] = useState(false)
  const creating = (createMut as any).isLoading || creatingLocal || false

  async function handleCreate() {
    if (creating) return
    setCreatingLocal(true)
    try {
      await createMut.mutateAsync({ collection_id: selected.id, category_id: form.category_id, title: form.title, content: form.content, keywords: form.keywords })
    } finally {
      setCreatingLocal(false)
    }
  }

  if (!selected) return <div><h3>Tạo nội dung</h3><div>Chưa chọn bộ sưu tập</div></div>

  return (
    <div>
      <h3>Tạo nội dung</h3>
      <div>Bộ sưu tập đã chọn: <strong>{selected.name}</strong></div>
      <div style={{marginTop:12,maxWidth:800}}>
        <div style={{display:'flex',gap:12,alignItems:'center',marginBottom:8}}>
          <input placeholder="Tiêu đề" value={form.title} onChange={e=>setForm({...form, title: e.target.value})} style={{flex:1}} />
          <select value={form.category_id} onChange={e=>setForm({...form, category_id: e.target.value})} style={{width:260}}>
            <option value="">-- Chọn danh mục --</option>
            {categories?.map((c:any)=> <option key={c.id} value={String(c.id)}>{c.name}</option>)}
          </select>
        </div>
        <div style={{marginBottom:6}}>
          <textarea className="nice-textarea" placeholder="Nội dung" value={form.content} maxLength={CONTENT_MAX} onChange={e=>setForm({...form, content: e.target.value})} style={{width:'100%',height:200}} />
          <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:8,marginTop:6}}>
            <button onClick={()=>setForm(f=>({ ...f, content: (f.content || '').replace(/\r?\n+/g,' ').replace(/ {2,}/g,' ').trim() }))}>Dồn thành 1 hàng</button>
            <div className="textarea-counter">Ký tự: {form.content.length}/{CONTENT_MAX}</div>
          </div>
        </div>
        <div style={{marginTop:12}}>
          <div style={{marginBottom:8}}>
            <input placeholder="Từ khóa (phân tách bằng dấu phẩy)" value={form.keywords} onChange={e=>setForm({...form, keywords: e.target.value})} style={{width:'100%'}} />
          </div>
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>navigate('/contents')} disabled={creating}>Hủy</button>
            <button disabled={!form.title || !form.category_id || !form.keywords || creating} onClick={handleCreate}>{creating ? 'Đang tạo...' : 'Tạo'}</button>
          </div>
        </div>
    </div>
    </div>
  )
}
