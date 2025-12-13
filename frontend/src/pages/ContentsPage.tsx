import React, { useState } from 'react'
import useCollectionStore from '@/stores/collectionStore'
import Modal from '@/components/Modal'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import { toast } from 'react-hot-toast'

export default function ContentsPage(){
  const selected = useCollectionStore((s:any) => s.selected)
  const qc = useQueryClient()
  const [showCreate, setShowCreate] = useState(false)
  const [showEdit, setShowEdit] = useState<any|null>(null)

  const { data: categories } = useQuery({
    queryKey: ['categories', selected?.id || 'none'],
    enabled: !!selected?.id,
    queryFn: async ()=>{
      const r = await api.get('/categories', { params: { collectionId: selected?.id } })
      return r.data as any[]
    }
  })

  const { data, isLoading } = useQuery({
    queryKey: ['contents', selected?.id || 'none'],
    enabled: !!selected?.id,
    queryFn: async ()=>{
      const r = await api.get('/contents', { params: { collectionId: selected?.id } })
      return r.data as any[]
    }
  })

  const createMut = useMutation({
    mutationFn: async (payload:any)=>{
      const r = await api.post('/contents', payload)
      return r.data
    },
    onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['contents', selected?.id || 'none'] }); toast.success('Tạo nội dung xong') },
    onError: ()=>toast.error('Tạo thất bại')
  })

  const editMut = useMutation({
    mutationFn: async ({id,payload}:{id:number,payload:any})=>{
      await api.put(`/contents/${id}`, payload)
    },
    onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['contents', selected?.id || 'none'] }); toast.success('Cập nhật xong') },
    onError: ()=>toast.error('Cập nhật thất bại')
  })

  const delMut = useMutation({
    mutationFn: async (id:number)=>{
      await api.delete(`/contents/${id}`)
    },
    onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['contents', selected?.id || 'none'] }); toast.success('Xóa xong') },
    onError: ()=>toast.error('Xóa thất bại')
  })

  const [createForm, setCreateForm] = useState({ title: '', content: '', category_id: '' })
  const [editForm, setEditForm] = useState({ id: 0, title: '', content: '', category_id: '' })
  const CONTENT_MAX = 5000

  if (!selected) return <div><h3>Nội dung</h3><div>Chưa chọn bộ sưu tập</div></div>

  return (
    <div>
      <h3>Nội dung</h3>
      <div>Bộ sưu tập đã chọn: <strong>{selected.name}</strong></div>
      <div style={{marginTop:12, marginBottom:12}}>
        <button onClick={()=>setShowCreate(true)}>Tạo nội dung</button>
      </div>

      {isLoading? <div>Loading...</div> : (
        <table style={{width:'100%',borderCollapse:'collapse'}}>
          <thead><tr><th>ID</th><th>Tiêu đề</th><th>Danh mục</th><th>Hành động</th></tr></thead>
          <tbody>
            {data?.map((d:any)=> (
              <tr key={d.id}>
                <td>{d.id}</td>
                <td>{d.title}</td>
                <td>{d.category_id}</td>
                <td style={{display:'flex',gap:8}}>
                  <button onClick={()=>{ setShowEdit(d); setEditForm({ id: d.id, title: d.title, content: d.content || '', category_id: d.category_id || '' }) }}>Sửa</button>
                  <button onClick={()=>delMut.mutate(d.id)}>Xóa</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showCreate && (
        <Modal title="Tạo nội dung mới" onClose={()=>setShowCreate(false)} width={520} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>setShowCreate(false)}>Hủy</button>
            <button disabled={!createForm.title || !createForm.category_id} onClick={async ()=>{ await createMut.mutateAsync({ collection_id: selected.id, category_id: createForm.category_id, title: createForm.title, content: createForm.content }); setShowCreate(false); setCreateForm({ title:'', content:'', category_id:''}) }}>Tạo</button>
          </div>
        )}>
          <div style={{marginBottom:8}}>
            <input placeholder="Tiêu đề" value={createForm.title} onChange={e=>setCreateForm({...createForm, title: e.target.value})} style={{width:'100%'}} />
          </div>
          <div style={{marginBottom:8}}>
            <select value={createForm.category_id} onChange={e=>setCreateForm({...createForm, category_id: e.target.value})} style={{width:'100%'}}>
              <option value="">-- Chọn danh mục --</option>
              {categories?.map((c:any)=> <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
          </div>
          <div style={{marginBottom:6}}>
            <textarea className="nice-textarea" placeholder="Nội dung" value={createForm.content} maxLength={CONTENT_MAX} onChange={e=>setCreateForm({...createForm, content: e.target.value})} style={{width:'100%',height:120}} />
            <div className="textarea-counter">Ký tự: {createForm.content.length}/{CONTENT_MAX}</div>
          </div>
        </Modal>
      )}

      {showEdit && (
        <Modal title="Sửa nội dung" onClose={()=>setShowEdit(null)} width={520} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>setShowEdit(null)}>Hủy</button>
            <button disabled={!editForm.title || !editForm.category_id} onClick={async ()=>{ await editMut.mutateAsync({ id: editForm.id, payload: { collection_id: selected.id, category_id: editForm.category_id, title: editForm.title, content: editForm.content } }); setShowEdit(null) }}>Lưu</button>
          </div>
        )}>
          <div style={{marginBottom:8}}>
            <input placeholder="Tiêu đề" value={editForm.title} onChange={e=>setEditForm({...editForm, title: e.target.value})} style={{width:'100%'}} />
          </div>
          <div style={{marginBottom:8}}>
            <select value={editForm.category_id} onChange={e=>setEditForm({...editForm, category_id: e.target.value})} style={{width:'100%'}}>
              <option value="">-- Chọn danh mục --</option>
              {categories?.map((c:any)=> <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
          </div>
          <div style={{marginBottom:6}}>
            <textarea className="nice-textarea" placeholder="Nội dung" value={editForm.content} maxLength={CONTENT_MAX} onChange={e=>setEditForm({...editForm, content: e.target.value})} style={{width:'100%',height:120}} />
            <div className="textarea-counter">Ký tự: {editForm.content.length}/{CONTENT_MAX}</div>
          </div>
        </Modal>
      )}

    </div>
  )
}
