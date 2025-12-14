import React, { useState } from 'react'
import useCollectionStore from '@/stores/collectionStore'
import Modal from '@/components/Modal'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import { toast } from 'react-hot-toast'

export default function CategoriesPage(){
  const selected = useCollectionStore((s:any) => s.selected)
  const qc = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['categories', selected?.id || 'none'],
    enabled: !!selected?.id,
    queryFn: async ()=>{
      const r = await api.get('/categories', { params: { collectionId: selected?.id } })
      return r.data as any[]
    }
  })

  const createMut = useMutation({
    mutationFn: async (name:string)=>{
      const r = await api.post('/categories', { collection_id: selected?.id, name })
      return r.data
    },
    onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['categories', selected?.id || 'none'] }); toast.success('Tạo danh mục xong', { id: 'cat-create-success' }); setShowCreate(false); setCreateName('') },
    onError: (err:any)=>{ toast.error(err?.response?.data?.error || 'Tạo thất bại', { id: 'cat-create-error' }) }
  })

  const editMut = useMutation({
    mutationFn: async ({id,name}:{id:number,name:string})=>{
      await api.put(`/categories/${id}`, { name })
    },
    onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['categories', selected?.id || 'none'] }); toast.success('Cập nhật xong', { id: 'cat-edit-success' }) },
    onError: ()=>toast.error('Cập nhật thất bại', { id: 'cat-edit-error' })
  })

  const delMut = useMutation({
    mutationFn: async ({id,force}:{id:number,force?:boolean})=>{
      await api.delete(`/categories/${id}`, { params: force ? { force: true } : {} })
    },
    onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['categories', selected?.id || 'none'] }); toast.success('Xóa xong', { id: 'cat-delete-success' }) },
    onError: (err:any)=>{
      const requires = err?.response?.data?.requiresConfirm
      if (requires) toast.error('Cần xác nhận xóa toàn bộ nội dung', { id: 'cat-delete-requires-confirm' })
      else toast.error('Xóa thất bại', { id: 'cat-delete-error' })
    }
  })

  const creating = (createMut as any).isLoading || false
  const editing = (editMut as any).isLoading || false
  const deleting = (delMut as any).isLoading || false

  // modal state
  const [showCreate, setShowCreate] = useState(false)
  const [createName, setCreateName] = useState('')
  const [editTarget, setEditTarget] = useState<any|null>(null)
  const [editName, setEditName] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<any|null>(null)
  const [forceDeleteTarget, setForceDeleteTarget] = useState<any|null>(null)

  if (!selected) return <div><h3>Danh mục</h3><div>Chưa chọn bộ sưu tập</div></div>

  return (
    <div>
      <h3>Danh mục</h3>
      <div>Bộ sưu tập đã chọn: <strong>{selected.name}</strong></div>
      <div style={{marginTop:12, marginBottom:12}}>
        <button onClick={()=>setShowCreate(true)} disabled={creating}>{creating ? 'Đang tạo...' : 'Tạo danh mục'}</button>
      </div>

      {isLoading ? (
        <div>Loading...</div>
      ) : (
        <>
          {(!data || data.length === 0) ? (
            <div>Chưa có danh mục nào trong bộ sưu tập này.</div>
          ) : (
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead><tr><th style={{width:80}}>ID</th><th>Tên</th><th style={{width:120}}>Số nội dung</th><th>Hành động</th></tr></thead>
              <tbody>
                {data?.map((d:any)=> (
                  <tr key={d.id}>
                    <td>{d.id}</td>
                    <td>{d.name}</td>
                    <td>{d.contents_count ?? d.count ?? '-'}</td>
                    <td style={{display:'flex',gap:8}}>
                      <button onClick={()=>{ setEditTarget(d); setEditName(d.name) }} disabled={editing}>{editing ? 'Đang...' : 'Sửa'}</button>
                      <button onClick={()=>setDeleteTarget(d)} disabled={deleting}>{deleting ? 'Đang xóa...' : 'Xóa'}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {showCreate && (
        <Modal title="Tạo danh mục mới" onClose={()=>setShowCreate(false)} footer={(
            <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>setShowCreate(false)} disabled={creating}>Hủy</button>
            <button disabled={!createName || creating} onClick={async ()=>{ try { await createMut.mutateAsync(createName); setCreateName('') } catch (err:any) { toast.error(err?.response?.data?.error || err?.message || 'Tạo thất bại') } }}>{creating ? 'Đang tạo...' : 'Tạo'}</button>
          </div>
        )}>
          <input placeholder="Tên danh mục" value={createName} onChange={e=>setCreateName(e.target.value)} style={{width:'100%',marginBottom:12}} />
        </Modal>
      )}

      {editTarget && (
        <Modal title="Sửa danh mục" onClose={()=>setEditTarget(null)} footer={(
            <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>setEditTarget(null)} disabled={editing}>Hủy</button>
            <button disabled={!editName || editing} onClick={async ()=>{ await editMut.mutateAsync({ id: editTarget.id, name: editName }); setEditTarget(null) }}>{editing ? 'Đang lưu...' : 'Lưu'}</button>
          </div>
        )}>
          <input placeholder="Tên danh mục" value={editName} onChange={e=>setEditName(e.target.value)} style={{width:'100%',marginBottom:12}} />
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="Xác nhận xóa" onClose={()=>setDeleteTarget(null)} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:4}}>
            <button onClick={()=>setDeleteTarget(null)}>Hủy</button>
            <button onClick={async ()=>{ try { await delMut.mutateAsync({ id: deleteTarget.id }); setDeleteTarget(null) } catch (err:any){ if (err?.response?.data?.requiresConfirm) { setForceDeleteTarget(deleteTarget); setDeleteTarget(null)} } }}>Xóa</button>
          </div>
        )}>
          <div>Bạn có chắc muốn xóa danh mục "{deleteTarget.name}"?</div>
        </Modal>
      )}

      {forceDeleteTarget && (
        <Modal title="Xác nhận xóa (force)" onClose={()=>setForceDeleteTarget(null)} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:4}}>
            <button onClick={()=>setForceDeleteTarget(null)}>Hủy</button>
            <button onClick={async ()=>{ await delMut.mutateAsync({ id: forceDeleteTarget.id, force:true }); setForceDeleteTarget(null) }}>Xóa (force)</button>
          </div>
        )}>
          <div>Danh mục này có nội dung liên quan. Xác nhận xóa toàn bộ?</div>
        </Modal>
      )}

    </div>
  )
}
