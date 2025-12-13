import React, { useState } from 'react'
import useCollectionStore from '@/stores/collectionStore'
import Modal from '@/components/Modal'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import { toast } from 'react-hot-toast'

export default function ContentsPage(){
  const selected = useCollectionStore((s:any) => s.selected)
  const qc = useQueryClient()
  const navigate = useNavigate()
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

  const editing = (editMut as any).isLoading || false
  const deleting = (delMut as any).isLoading || false

  const [editForm, setEditForm] = useState({ id: 0, title: '', content: '', category_id: '', keywords: '' })
  const CONTENT_MAX = 5000

  if (!selected) return <div><h3>Nội dung</h3><div>Chưa chọn bộ sưu tập</div></div>

  return (
    <div>
      <h3>Nội dung</h3>
      <div>Bộ sưu tập đã chọn: <strong>{selected.name}</strong></div>
      <div style={{marginTop:12, marginBottom:12}}>
        <button onClick={()=>navigate('/contents/new')}>Tạo nội dung</button>
      </div>

      {isLoading? <div>Loading...</div> : (
        <table style={{width:'100%',borderCollapse:'collapse'}}>
          <thead><tr><th>ID</th><th>Tiêu đề</th><th>Danh mục</th><th>Từ khóa</th><th>Hành động</th></tr></thead>
          <tbody>
            {data?.map((d:any)=> (
              <tr key={d.id}>
                <td>{d.id}</td>
                <td>{d.title}</td>
                <td>{d.category_id}</td>
                <td style={{maxWidth:240,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{d.keywords || ''}</td>
                <td style={{display:'flex',gap:8}}>
                  <button onClick={()=>{ setShowEdit(d); setEditForm({ id: d.id, title: d.title, content: d.content || '', category_id: d.category_id || '', keywords: d.keywords || '' }) }} disabled={editing}>{editing ? 'Đang...' : 'Sửa'}</button>
                  <button onClick={()=>delMut.mutate(d.id)} disabled={deleting}>{deleting ? 'Đang xóa...' : 'Xóa'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showEdit && (
        <Modal title="Sửa nội dung" onClose={()=>setShowEdit(null)} width={520} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>setShowEdit(null)} disabled={editing}>Hủy</button>
            <button disabled={!editForm.title || !editForm.category_id || editing} onClick={async ()=>{ try{ await editMut.mutateAsync({ id: editForm.id, payload: { collection_id: selected.id, category_id: editForm.category_id, title: editForm.title, content: editForm.content, keywords: editForm.keywords } }); setShowEdit(null) } finally{} }}>{editing ? 'Đang lưu...' : 'Lưu'}</button>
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
          <div style={{marginBottom:8}}>
            <input placeholder="Từ khóa (phân tách bằng dấu phẩy)" value={editForm.keywords} onChange={e=>setEditForm({...editForm, keywords: e.target.value})} />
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
