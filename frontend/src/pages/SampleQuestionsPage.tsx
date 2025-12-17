import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import { toast } from 'react-hot-toast'

export default function SampleQuestionsPage(){
  const qc = useQueryClient()
  const { data = [], isLoading } = useQuery({ queryKey: ['sample_questions'], queryFn: async ()=>{ const r = await api.get('/sample_questions'); return r.data as any[] } })
  const [editing, setEditing] = useState<number|null>(null)
  const [editText, setEditText] = useState('')
  const [newText, setNewText] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const filtered = (data || []).filter((q:any)=> String(q.question || '').toLowerCase().includes(search.trim().toLowerCase()))
  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const pageItems = filtered.slice((page-1)*pageSize, (page-1)*pageSize + pageSize)

  const createMut = useMutation({ mutationFn: async (payload:any)=>{ const r = await api.post('/sample_questions', payload); return r.data }, onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['sample_questions'] }); toast.success('Tạo xong') }, onError: ()=>toast.error('Tạo thất bại') })
  const editMut = useMutation({ mutationFn: async ({id,question}:{id:number,question:string})=>{ await api.put(`/sample_questions/${id}`, { question }) }, onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['sample_questions'] }); toast.success('Cập nhật xong') }, onError: ()=>toast.error('Cập nhật thất bại') })
  const delMut = useMutation({ mutationFn: async (id:number)=>{ await api.delete(`/sample_questions/${id}`) }, onSuccess: ()=>{ qc.invalidateQueries({ queryKey:['sample_questions'] }); toast.success('Xóa xong') }, onError: ()=>toast.error('Xóa thất bại') })

  // reset page when search/pageSize changes
  React.useEffect(()=>{ setPage(1) }, [search, pageSize])

  return (
    <div>
      <h3>Câu hỏi mẫu</h3>
      <div style={{marginBottom:12}}>
        <div style={{display:'flex',gap:8,alignItems:'center'}}>
          <input placeholder="Tìm kiếm" value={search} onChange={e=>setSearch(e.target.value)} style={{width:240}} />
          <div style={{flex:1}} />
          <select value={pageSize} onChange={e=>setPageSize(Number(e.target.value))}>
            <option value={5}>5</option>
            <option value={10}>10</option>
            <option value={20}>20</option>
          </select>
        </div>
      </div>

      <div style={{marginBottom:12}}>
        <div style={{display:'flex',gap:8}}>
          <input placeholder="Câu hỏi mới" value={newText} onChange={e=>setNewText(e.target.value)} style={{flex:1}} />
          <button disabled={!newText.trim() || (createMut as any).isLoading} onClick={async ()=>{ try{ await createMut.mutateAsync({ question: newText.trim() }); setNewText('') }catch{} }}>Tạo</button>
        </div>
      </div>

      {isLoading? <div>Loading...</div> : (
        <div style={{display:'flex',flexDirection:'column',gap:8}}>
          {pageItems.map((q:any)=>(
            <div key={q.id} style={{display:'flex',gap:8,alignItems:'center'}}>
              {editing===q.id ? (
                <>
                  <input style={{flex:1}} value={editText} onChange={e=>setEditText(e.target.value)} />
                  <button onClick={async ()=>{ try{ await editMut.mutateAsync({ id: q.id, question: String(editText || q.question) }); setEditing(null); setEditText('') }catch{} }}>Lưu</button>
                  <button onClick={()=>{ setEditing(null); setEditText('') }}>Hủy</button>
                </>
              ) : (
                <>
                  <div style={{flex:1}}>{q.question}</div>
                  <button onClick={()=>{ setEditing(q.id); setEditText(q.question || '') }}>Sửa</button>
                  <button onClick={async ()=>{ if (!confirm('Xóa câu hỏi?')) return; try{ await delMut.mutateAsync(q.id) }catch{} }} style={{color:'#c00'}}>Xóa</button>
                </>
              )}
            </div>
          ))}

          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginTop:12}}>
            <div>Hiển thị {((page-1)*pageSize)+1} - {Math.min(page*pageSize, total)} của {total}</div>
            <div style={{display:'flex',gap:8,alignItems:'center'}}>
              <button onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={page<=1}>Prev</button>
              <span>Trang {page}/{totalPages}</span>
              <button onClick={()=>setPage(p=>Math.min(totalPages,p+1))} disabled={page>=totalPages}>Next</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
