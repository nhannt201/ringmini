import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import { toast } from 'react-hot-toast'
import useCollectionStore from '@/stores/collectionStore'
import Modal from '@/components/Modal'

type Collection = { id:number, name:string, type:string }

export default function CollectionsPage(){
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['collections'],
    queryFn: async ()=>{
      const r = await api.get('/collections')
      return r.data as Collection[]
    }
  })

  // modal state and form fields (no default type)
  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState('')

  const create = useMutation({
    mutationFn: async ()=>{
      const payload: any = { name }
      if (type) payload.type = type
      const r = await api.post('/collections', payload)
      return r.data
    },
    onMutate: ()=>{
      // show a loading toast
      return toast.loading('Đang tạo...')
    },
    onError: (err: any)=>{
      toast.error('Tạo thất bại')
    },
    onSuccess:()=>{qc.invalidateQueries({ queryKey: ['collections'] }); toast.success('Tạo collection xong'); setShowCreate(false); setName(''); setType('')},
    onSettled: ()=>{
      // ensure loading toasts are removed
      toast.dismiss()
    }
  })

  const remove = useMutation({
    mutationFn: async ({ id, force }:{id:number,force?:boolean})=>{
      await api.delete(`/collections/${id}`, { params: force ? { force: true } : {} })
    },
    onSuccess:(_, vars:any)=>{
      qc.invalidateQueries({ queryKey: ['collections'] }); toast.success('Xóa xong')
      try {
        const selected = useCollectionStore.getState().selected
        if (selected && vars?.id && Number(selected.id) === Number(vars.id)) {
          useCollectionStore.getState().clearSelectedId()
        }
      } catch (e) {}
    },
    onError: (err: any, vars: any)=>{
      // If backend asks for confirmation (has dependent rows), show force-confirm modal
      const requires = err?.response?.data?.requiresConfirm;
      if (requires && vars?.id) {
        const found = data?.find((d:any)=>d.id === vars.id)
        setForceConfirmTarget(found ? { id: found.id, name: found.name } : { id: vars.id, name: '' })
      } else {
        toast.error('Xóa thất bại')
      }
    }
  })

  const creating = (create as any).isLoading || (create as any).isPending || false
  const deleting = (remove as any).isLoading || (remove as any).isPending || false

  // deletion UI state
  const [deleteTarget, setDeleteTarget] = useState<{id:number,name:string}|null>(null)
  const [forceConfirmTarget, setForceConfirmTarget] = useState<{id:number,name:string}|null>(null)

  async function performDelete(id:number){
    try {
      await remove.mutateAsync({ id })
      setDeleteTarget(null)
    } catch (err:any) {
      // onError of mutation will handle showing force modal when needed
    }
  }

  async function performForceDelete(id:number){
    try {
      await remove.mutateAsync({ id, force: true })
      setForceConfirmTarget(null)
      setDeleteTarget(null)
    } catch (err:any) {
      toast.error('Xóa thất bại')
    }
  }

  return (
    <div>
      <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:12}}>
        <h3 style={{flex:1,margin:0,fontSize:20}}>Bộ sưu tập</h3>
        <div style={{fontSize:13,fontWeight:600}}>DANH MỤC CHUNG</div>
      </div>

      <div style={{marginBottom:12}}>
        <button onClick={()=>setShowCreate(true)}>Tạo bộ sưu tập</button>
      </div>

      {isLoading? <div>Loading...</div> : (
        <table style={{width:'100%',borderCollapse:'collapse'}}>
          <thead><tr><th>ID</th><th>Name</th><th>Type</th><th>Action</th></tr></thead>
          <tbody>
            {data?.map(c=> (
              <tr key={c.id}>
                <td>{c.id}</td>
                <td>{c.name}</td>
                <td>{c.type}</td>
                <td><button onClick={()=>setDeleteTarget({id:c.id,name:c.name})} disabled={deleting}>Xóa</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showCreate && (
        <Modal title="Tạo bộ sưu tập mới" onClose={()=>setShowCreate(false)} width={380} footer={(
          <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
            <button onClick={()=>setShowCreate(false)} disabled={creating}>Hủy</button>
            <button disabled={!name || !type || creating} onClick={()=>create.mutate()}>{creating ? 'Đang tạo...' : 'Tạo'}</button>
          </div>
        )}>
          <div style={{marginBottom:8}}>
            <input placeholder="Tên" value={name} onChange={e=>setName(e.target.value)} maxLength={180} style={{width:'100%'}} />
          </div>
          <div style={{marginBottom:12}}>
            <input placeholder="Loại (nhập giá trị, ví dụ: image_collections)" value={type} onChange={e=>setType(e.target.value)} style={{width:'100%'}} />
          </div>
        </Modal>
      )}

      {/* Confirm delete modal */}
      {deleteTarget && (
        <Modal title="Xác nhận xóa" onClose={()=>setDeleteTarget(null)} footer={(
          <div style={{display:'flex',gap:8,justifyContent:'flex-end',marginTop:4}}>
            <button onClick={()=>setDeleteTarget(null)} disabled={deleting}>Hủy</button>
            <button onClick={()=>performDelete(deleteTarget.id)} disabled={deleting}>{deleting ? 'Đang xóa...' : 'Xóa'}</button>
          </div>
        )}>
          <div>Bạn có chắc muốn xóa bộ sưu tập "{deleteTarget.name}" (ID: {deleteTarget.id})?</div>
        </Modal>
      )}

      {/* Force delete modal (when backend requires) */}
      {forceConfirmTarget && (
        <Modal title="Xác nhận xóa (bắt buộc)" onClose={()=>setForceConfirmTarget(null)} footer={(
          <div style={{display:'flex',gap:8,justifyContent:'flex-end',marginTop:4}}>
            <button onClick={()=>setForceConfirmTarget(null)} disabled={deleting}>Hủy</button>
            <button onClick={()=>performForceDelete(forceConfirmTarget.id)} disabled={deleting}>{deleting ? 'Đang xóa...' : 'Xóa (force)'}</button>
          </div>
        )}>
          <div>Server cho biết bộ sưu tập có nội dung/danh mục liên quan. Xác nhận xóa toàn bộ (force)?</div>
        </Modal>
      )}
    </div>
  )
}
