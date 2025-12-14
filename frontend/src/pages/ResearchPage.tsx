import React, { useState, useEffect } from 'react'
import useCollectionStore from '@/stores/collectionStore'
import useCategoryStore from '@/stores/categoryStore'
import Modal from '@/components/Modal'
import api from '@/api'
import { toast } from 'react-hot-toast'

export default function ResearchPage(){
  const selected = useCollectionStore((s:any) => s.selected)
  const selectedCategory = useCategoryStore((s:any) => s.selected)
  const [queryText, setQueryText] = useState('')
  const [results, setResults] = useState<any[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [topK, setTopK] = useState<number>(10)
  const [scoreThreshold, setScoreThreshold] = useState<number>(0.05)
  const [selectedResult, setSelectedResult] = useState<any|null>(null)
  const [saved, setSaved] = useState<{id:string, name:string, query:string}[]>([])
  const [showSaveModal, setShowSaveModal] = useState(false)
  const [saveName, setSaveName] = useState('')

  useEffect(()=>{
    try { const raw = localStorage.getItem('saved_research') || '[]'; setSaved(JSON.parse(raw)) } catch { setSaved([]) }
  }, [])

  // load defaults from server settings so Research page respects saved Top-K and Confidence
  useEffect(()=>{ (async ()=>{
    try{
      const r = await api.get('/chat/settings')
      const d = r.data || {}
      setTopK(d.top_k || d.topK || 10)
      setScoreThreshold(d.score_threshold || d.scoreThreshold || 0.05)
    }catch(e){}
  })() }, [])

  function persistSaved(list:any[]){
    try { localStorage.setItem('saved_research', JSON.stringify(list)); setSaved(list) } catch {}
  }

  // allow any non-empty trimmed query

  function sanitizeInput(s: string){
    try{
      return String(s)
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
        .replace(/[\u0000-\u001F\u007F]+/g, '')
        .replace(/[<>]/g, '');
    }catch{ return '' }
  }

  async function doSearch(query?: string){
    const q = (typeof query === 'string' ? query : queryText).trim()
    if (!selected) { toast.error('Chưa chọn bộ sưu tập'); return }
    if (!q) { toast.error('Nhập truy vấn trước khi tìm'); return }
    setIsSearching(true)
    try {
      const safeQ = sanitizeInput(q)
      const body: any = { query: safeQ, limit: topK };
      // prefer sending collectionType (qdrant collection name) when available
      if (selected?.type) body.collectionType = selected.type
      else body.collectionId = selected.id
      if (selectedCategory?.id) body.categoryId = selectedCategory.id
      if (scoreThreshold !== undefined && scoreThreshold !== null) body.scoreThreshold = Number(scoreThreshold)
      const r = await api.post('/search', body)
      setResults(r.data || [])
    } catch (e:any){
      console.error('search error', e)
      const msg = e?.response?.data?.error || e?.message || 'Tìm kiếm thất bại'
      toast.error(msg)
    } finally {
      setIsSearching(false)
    }
  }

  function saveQuery(){
    const raw = queryText || ''
    const safe = sanitizeInput(raw)
    const item = { id: String(Date.now()), name: saveName || safe.slice(0,40), query: safe }
    const next = [item, ...saved]
    persistSaved(next)
    setShowSaveModal(false)
    setSaveName('')
    toast.success('Lưu truy vấn xong')
  }

  function deleteSaved(id:string){
    const next = saved.filter(s=>s.id!==id)
    persistSaved(next)
    toast.success('Xóa lưu ý thành công')
  }

  if (!selected) return <div><h3>Nghiên cứu</h3><div>Chưa chọn bộ sưu tập</div></div>

  return (
    <div>
      <h3>Nghiên cứu</h3>
      <div>Bộ sưu tập đã chọn: <strong>{selected.name}</strong></div>
      <div style={{marginTop:12, display:'flex', alignItems:'center', gap:8}}>
        <input placeholder="Nhập truy vấn" value={queryText} onChange={e=>setQueryText(e.target.value)} style={{width:360}} />
        <label style={{display:'flex',alignItems:'center',gap:6}}>
          Top-K:
          <select value={topK} onChange={e=>setTopK(Number(e.target.value))}>
            <option value={5}>5</option>
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
          </select>
        </label>
        <label style={{display:'flex',alignItems:'center',gap:6}}>
          Confidence:
          <input type="number" step="0.01" min="0" max="1" value={scoreThreshold} onChange={e=>setScoreThreshold(Number(e.target.value))} style={{width:80}} />
        </label>
        <button onClick={()=>doSearch()} style={{marginLeft:8}} disabled={isSearching || !(queryText || '').trim()}>{isSearching ? 'Đang tìm...' : `Tìm`}</button>
        <button onClick={()=>setShowSaveModal(true)} style={{marginLeft:8}}>Lưu truy vấn</button>
      </div>

      <div style={{marginTop:12}}>
        <h4>Kết quả</h4>
        {(
          (selectedCategory?.id ? results.filter((r:any)=>r.content) : results)
        ).map((r:any)=> (
          <div key={String(r.id)} style={{borderBottom:'1px solid #eee',padding:8,cursor:'pointer'}} onClick={()=>setSelectedResult(r)}>
            <div><strong>{r.content?.title || r.payload?.title || 'Không có tiêu đề'}</strong> — score: {Math.round((r.score||0)*1000)/1000}</div>
            <div style={{fontSize:13,color:'#333'}}>Từ khóa: {r.content?.keywords || r.payload?.keywords || ''}</div>
            <div style={{fontSize:13,color:'#333'}}>{r.content?.content ? r.content.content.slice(0,200) : ''}</div>
          </div>
        ))}
      </div>

      <div style={{marginTop:12}}>
        <h4>Truy vấn đã lưu</h4>
          {saved.map(s=> (
          <div key={s.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:6}}>
            <div style={{flex:1}}>{s.name}</div>
              <div style={{display:'flex',gap:8}}>
              <button onClick={()=>{ setQueryText(s.query); doSearch(s.query) }} disabled={isSearching || !String(s.query || '').trim()}>{isSearching ? 'Đang...' : 'Chạy'}</button>
              <button onClick={()=>{ setSaveName(s.name); setShowSaveModal(true); setQueryText(s.query) }}>Sửa</button>
              <button onClick={()=>deleteSaved(s.id)}>Xóa</button>
            </div>
          </div>
        ))}
      </div>

      {showSaveModal && (
        <Modal title="Lưu truy vấn" onClose={()=>setShowSaveModal(false)} footer={(
          <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
            <button onClick={()=>setShowSaveModal(false)}>Hủy</button>
            <button onClick={saveQuery}>Lưu</button>
          </div>
        )}>
          <input placeholder="Tên" value={saveName} onChange={e=>setSaveName(e.target.value)} style={{width:'100%',marginBottom:12}} />
        </Modal>
      )}

      {selectedResult && (
        <Modal title={selectedResult.content?.title || selectedResult.payload?.title || 'Kết quả'} onClose={()=>setSelectedResult(null)} footer={(
          <div style={{display:'flex',justifyContent:'flex-end'}}>
            <button onClick={()=>setSelectedResult(null)}>Đóng</button>
          </div>
        )}>
          <div style={{marginBottom:8}}><strong>Tiêu đề:</strong> {selectedResult.content?.title || selectedResult.payload?.title || '—'}</div>
          <div style={{marginBottom:8}}><strong>Danh mục:</strong> {selectedResult.category_name || selectedResult.content?.category_name || selectedResult.payload?.category_name || selectedResult.content?.category_id || selectedResult.payload?.category_id || '—'}</div>
          <div style={{marginBottom:8}}><strong>Từ khóa:</strong> {selectedResult.content?.keywords || selectedResult.payload?.keywords || ''}</div>
          <div style={{marginTop:8}}><strong>Nội dung:</strong>
            <div style={{marginTop:6,whiteSpace:'pre-wrap',lineHeight:1.5}}>
              {selectedResult.content?.content || selectedResult.payload?.content || selectedResult.payload?.text || '—'}
            </div>
          </div>
        </Modal>
      )}

    </div>
  )
}
