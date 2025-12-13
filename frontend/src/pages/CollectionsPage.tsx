import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import toast, { Toaster } from 'react-hot-toast'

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

  const [name, setName] = useState('')
  const [type, setType] = useState('image_collections')

  const create = useMutation({
    mutationFn: async ()=>{
      const r = await api.post('/collections',{name,type})
      return r.data
    },
    onSuccess:()=>{qc.invalidateQueries({ queryKey: ['collections'] }); (toast as any).success('Tạo collection xong')}
  })

  const remove = useMutation({
    mutationFn: async ({ id, force }:{id:number,force?:boolean})=>{
      await api.delete(`/collections/${id}`, { params: force ? { force: true } : {} })
    },
    onSuccess:()=>{qc.invalidateQueries({ queryKey: ['collections'] }); (toast as any).success('Xóa xong')}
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
            (toast as any).error('Xóa thất bại')
          }
        }
      } else {
          (toast as any).error('Xóa thất bại')
      }
    }
  }

  return (
    <div>
      <Toaster />
      <h3>Bộ sưu tập</h3>
      <div style={{marginBottom:12}}>
        <input placeholder="Tên" value={name} onChange={e=>setName(e.target.value)} maxLength={180} />
        <select value={type} onChange={e=>setType(e.target.value)}>
          <option value="image_collections">Hình ảnh</option>
          <option value="text_collections">Văn bản</option>
        </select>
        <button onClick={()=>create.mutate()}>Tạo</button>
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
    </div>
  )
}
