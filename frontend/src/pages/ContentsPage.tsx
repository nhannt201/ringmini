import React, { useState, useEffect } from 'react'
import { Trash2, Zap } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import useCollectionStore from '@/stores/collectionStore'
import useCategoryStore from '@/stores/categoryStore'
import Modal from '@/components/Modal'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '@/api'
import { toast } from 'react-hot-toast'

export default function ContentsPage(){
  const selected = useCollectionStore((s:any) => s.selected)
  const selectedCategory = useCategoryStore((s:any) => s.selected)
  const [searchParams, setSearchParams] = useSearchParams()
  const initialPage = Number(searchParams.get('page') || '1') || 1
  const [page, setPage] = useState<number>(initialPage)
  const PAGE_SIZE = 20
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [showEdit, setShowEdit] = useState<any|null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmTarget, setConfirmTarget] = useState<number|null>(null)

  const { data: categories } = useQuery({
    queryKey: ['categories', selected?.id || 'none'],
    enabled: !!selected?.id,
    queryFn: async ()=>{
      const r = await api.get('/categories', { params: { collectionId: selected?.id } })
      return r.data as any[]
    }
  })

  const [searchText, setSearchText] = useState('')
  const [searchField, setSearchField] = useState('all')
  useEffect(()=>{ setSearchParams((p)=>{ if (page>1) p.set('page',String(page)); else p.delete('page'); return p }) }, [page])

  // reset page when collection or category changes
  useEffect(()=>{ setPage(1); setSearchParams((p)=>{ p.delete('page'); return p }) }, [selected?.id, selectedCategory?.id])

  const { data, isLoading } = useQuery({
    queryKey: ['contents', selected?.id || 'none', selectedCategory?.id || 'all', page, searchText, searchField],
    enabled: !!selected?.id,
    queryFn: async ()=>{
      const params: any = { collectionId: selected?.id, page, limit: PAGE_SIZE };
      if (selectedCategory?.id) params.categoryId = selectedCategory.id;
      if (searchText) { params.q = searchText; params.field = searchField }
      const r = await api.get('/contents', { params })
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
  const [savingLocal, setSavingLocal] = useState(false)
  const saving = (editMut as any).isLoading || savingLocal || false

  const [editForm, setEditForm] = useState({ id: 0, title: '', question: '', context: '', content: '', category_id: '' })
  const TITLE_MAX = 120
  const QUESTION_MAX = 120
  const CONTEXT_MAX = 2000
  const CONTENT_MAX = 4000

  if (!selected) return <div><h3>Nội dung</h3><div>Chưa chọn bộ sưu tập</div></div>

  return (
    <div style={{padding:12}}>
      <div style={{maxWidth:1000,marginLeft:'auto',marginRight:'auto',padding:'0 12px',boxSizing:'border-box'}}>
        <h3 style={{marginTop:0}}>Nội dung</h3>
        <div>Bộ sưu tập đã chọn: <strong>{selected.name}</strong></div>
        <div style={{marginTop:12, marginBottom:12, display:'flex', gap:8, alignItems:'center'}}>
        <button onClick={()=>navigate('/contents/new')}>Tạo nội dung</button>
        <input placeholder="Tìm nhanh" value={searchText} onChange={e=>setSearchText(e.target.value)} style={{width:320}} />
        <select value={searchField} onChange={e=>setSearchField(e.target.value)} style={{width:160}}>
          <option value="all">Tất cả</option>
          <option value="title">Tiêu đề</option>
          <option value="question">Câu hỏi</option>
          <option value="context">Bối cảnh</option>
        </select>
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
                  <button onClick={()=>{ setShowEdit(d); setEditForm({ id: d.id, title: d.title, question: d.question || '', context: d.context || '', content: d.content || '', category_id: d.category_id || '' }) }} disabled={editing}>{editing ? 'Đang...' : 'Sửa'}</button>
                  <button onClick={()=>{ setConfirmTarget(d.id); setConfirmOpen(true); }} disabled={deleting}>{deleting ? 'Đang xóa...' : 'Xóa'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div style={{marginTop:12, display:'flex', gap:8, alignItems:'center'}}>
        <button onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={page<=1 || !data || data.length===0}>Prev</button>
        <div>Page {page}</div>
        <button onClick={()=>setPage(p=>p+1)} disabled={!data || data.length < PAGE_SIZE}>Next</button>
      </div>

      {showEdit && (
        <Modal title="Sửa nội dung" onClose={()=>setShowEdit(null)} width={520} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>setShowEdit(null)} disabled={saving}>Hủy</button>
            <button disabled={!editForm.title || !editForm.category_id || saving} onClick={async ()=>{
              if (saving) return
              setSavingLocal(true)
              try {
                await editMut.mutateAsync({ id: editForm.id, payload: { collection_id: selected.id, category_id: editForm.category_id, title: editForm.title, question: editForm.question, context: editForm.context, content: editForm.content } })
                setShowEdit(null)
              } catch (err) {
                // error handled by mutation onError
              } finally {
                setSavingLocal(false)
              }
            }}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
          </div>
        )}>
          <div style={{display:'flex',flexDirection:'column',gap:8,marginBottom:8}}>
            <div>
              <input placeholder="Tiêu đề" value={editForm.title} maxLength={TITLE_MAX} onChange={e=>setEditForm({...editForm, title: e.target.value.slice(0,TITLE_MAX)})} style={{width:'100%'}} />
              <div style={{fontSize:12,color:'#666',textAlign:'right'}}>{editForm.title.length}/{TITLE_MAX}</div>
            </div>
            <div>
              <input placeholder="Câu hỏi" value={editForm.question} maxLength={QUESTION_MAX} onChange={e=>setEditForm({...editForm, question: e.target.value.slice(0,QUESTION_MAX)})} style={{width:'100%'}} />
              <div style={{fontSize:12,color:'#666',textAlign:'right'}}>{editForm.question.length}/{QUESTION_MAX}</div>
            </div>
            <div>
              <textarea className="nice-textarea" placeholder="Bối cảnh (tùy chọn)" value={editForm.context} maxLength={CONTEXT_MAX} onChange={e=>setEditForm({...editForm, context: e.target.value.slice(0,CONTEXT_MAX)})} style={{width:'100%',height:100,resize:'vertical',minWidth:0}} />
              <div style={{fontSize:12,color:'#666',textAlign:'right'}}>{editForm.context.length}/{CONTEXT_MAX}</div>
            </div>
            <div>
              <select value={editForm.category_id} onChange={e=>setEditForm({...editForm, category_id: e.target.value})} style={{width:'100%'}}>
                <option value="">-- Chọn danh mục --</option>
                {categories?.map((c:any)=> <option key={c.id} value={String(c.id)}>{c.name}</option>)}
              </select>
            </div>
          </div>
          <div style={{marginBottom:6}}>
            <textarea className="nice-textarea" placeholder="Nội dung" value={editForm.content} maxLength={CONTENT_MAX} onChange={e=>setEditForm({...editForm, content: e.target.value.slice(0,CONTENT_MAX)})} style={{width:'100%',height:100,resize:'vertical',minWidth:0}} />
            <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:8,marginTop:6}}>
              <div style={{fontSize:12,color:'#666'}}>Ký tự: {editForm.content.length}/{CONTENT_MAX}</div>
              <button onClick={()=>setEditForm(f=>({ ...f, content: (f.content || '').replace(/\r?\n+/g,' ').replace(/ {2,}/g,' ').trim() }))} title="Dồn thành 1 hàng" style={{border:'none',background:'transparent',padding:6,display:'inline-flex',alignItems:'center',justifyContent:'center',cursor:'pointer'}}>
                <Zap size={16} />
              </button>
            </div>
          </div>
        </Modal>
      )}

      {confirmOpen && (
        <Modal title="Xác nhận xóa" onClose={()=>{ setConfirmOpen(false); setConfirmTarget(null) }} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>{ setConfirmOpen(false); setConfirmTarget(null) }}>Hủy</button>
            <button onClick={async ()=>{ try{ if (confirmTarget) await delMut.mutateAsync(confirmTarget); setConfirmOpen(false); setConfirmTarget(null); }catch{} }} disabled={deleting}>{deleting? 'Đang xóa...':'Xóa'}</button>
          </div>
        )}>
          <div>Bạn chắc chắn muốn xóa nội dung id {confirmTarget}?</div>
        </Modal>
      )}

      </div>
    </div>
  )
}
