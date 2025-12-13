import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import { toast, Toaster } from 'react-hot-toast'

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
    onSuccess:()=>{qc.invalidateQueries({ queryKey: ['collections'] }); toast.success('Tạo collection xong'); setShowCreate(false); setName(''); setType('')}
  })

  const remove = useMutation({
    mutationFn: async ({ id, force }:{id:number,force?:boolean})=>{
      await api.delete(`/collections/${id}`, { params: force ? { force: true } : {} })
    },
    onSuccess:()=>{qc.invalidateQueries({ queryKey: ['collections'] }); toast.success('Xóa xong')}
  })

  async function handleDelete(id:number){
    try {
      await remove.mutateAsync({ id })
    } catch (err: any) {
      const requires = err?.response?.data?.requiresConfirm;
      if (requires) {
        const ok = confirm('Collection đang có nội dung hoặc danh mục. Xác nhận xóa hết?')
        if (ok) {
          try {
            await remove.mutateAsync({ id, force: true })
          } catch (e:any) {
            toast.error('Xóa thất bại')
          }
        }
      } else {
          toast.error('Xóa thất bại')
      }
    }
  }

  return (
    <div>
      <Toaster />
      <h3>Bộ sưu tập</h3>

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
                <td><button onClick={()=>handleDelete(c.id)}>Xóa</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showCreate && (
        <div style={{position:'fixed',left:0,top:0,right:0,bottom:0,background:'rgba(0,0,0,0.4)',display:'flex',alignItems:'center',justifyContent:'center'}} onClick={()=>setShowCreate(false)}>
          <div style={{background:'#fff',padding:20,minWidth:360,borderRadius:8}} onClick={e=>e.stopPropagation()}>
            <h4>Tạo bộ sưu tập mới</h4>
            <div style={{marginBottom:8}}>
              <input placeholder="Tên" value={name} onChange={e=>setName(e.target.value)} maxLength={180} style={{width:'100%'}} />
            </div>
            <div style={{marginBottom:12}}>
              <input placeholder="Loại (nhập giá trị, ví dụ: image_collections)" value={type} onChange={e=>setType(e.target.value)} style={{width:'100%'}} />
            </div>
            <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button onClick={()=>setShowCreate(false)}>Hủy</button>
              <button disabled={!name || !type} onClick={()=>create.mutate()}>Tạo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
