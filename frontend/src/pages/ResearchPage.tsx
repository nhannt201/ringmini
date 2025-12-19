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
  const [resultLimit, setResultLimit] = useState<number>(10)
  const [scoreThreshold, setScoreThreshold] = useState<number>(0.05)
  const [semanticThreshold, setSemanticThreshold] = useState<number>(0.35)
  const [semanticContentThreshold, setSemanticContentThreshold] = useState<number>(0.35)
  const [semanticBatchSize, setSemanticBatchSize] = useState<number>(64)
  const [semanticRequireContentMatch, setSemanticRequireContentMatch] = useState<boolean>(false)
  const [showDebug, setShowDebug] = useState<boolean>(false)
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
      setResultLimit(d.result_limit ?? d.top_k ?? d.topK ?? 10)
      setScoreThreshold(d.score_threshold || d.scoreThreshold || 0.05)
      setSemanticThreshold(d.semantic_threshold ?? d.semanticThreshold ?? 0.35)
      setSemanticContentThreshold(d.semantic_content_threshold ?? d.semanticContentThreshold ?? d.semantic_threshold ?? d.semanticThreshold ?? 0.35)
      setSemanticBatchSize(d.semantic_batch_size ?? d.semanticBatchSize ?? 64)
      setSemanticRequireContentMatch(Boolean(d.semantic_require_content_match ?? d.semanticRequireContentMatch ?? 0))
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
      const body: any = { query: safeQ, limit: resultLimit };
      // prefer sending collectionType (qdrant collection name) when available
      if (selected?.type) body.collectionType = selected.type
      else body.collectionId = selected.id
      if (selectedCategory?.id) body.categoryId = selectedCategory.id
      if (scoreThreshold !== undefined && scoreThreshold !== null) body.scoreThreshold = Number(scoreThreshold)
      // include semantic hints (backend may use these overrides)
      body.semantic_threshold = Number(semanticThreshold)
      body.semantic_content_threshold = Number(semanticContentThreshold)
      body.semantic_batch_size = Number(semanticBatchSize)
      body.semantic_require_content_match = semanticRequireContentMatch ? 1 : 0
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
      <div style={{marginTop:12, display:'flex', gap:16, alignItems:'flex-start'}}>
        {/* Left: config pane */}
        <div style={{width:420, minWidth:320, borderRight:'1px solid #eee', paddingRight:12}}>
          <div style={{display:'flex',flexDirection:'column',gap:10}}>
            <input placeholder="Nhập truy vấn" value={queryText} onChange={e=>setQueryText(e.target.value)} style={{width:'100%'}} />

            <div style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center'}}>
              <label style={{display:'flex',alignItems:'center',gap:6}}>
                Giới hạn kết quả:
                <select value={resultLimit} onChange={e=>setResultLimit(Number(e.target.value))}>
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
            </div>

            <div style={{display:'flex',flexDirection:'column',gap:8}}>
              <div style={{display:'flex',flexDirection:'column'}}>
                <label style={{fontSize:12}}>Ngưỡng liên quan (so sánh với question)</label>
                <input type="number" step="0.01" min="0" max="1" value={semanticThreshold} onChange={e=>setSemanticThreshold(Number(e.target.value))} style={{width:140}} />
              </div>
              <div style={{display:'flex',flexDirection:'column'}}>
                <label style={{fontSize:12}}>Ngưỡng nội dung (so sánh với content)</label>
                <input type="number" step="0.01" min="0" max="1" value={semanticContentThreshold} onChange={e=>setSemanticContentThreshold(Number(e.target.value))} style={{width:140}} />
              </div>
              <div style={{display:'flex',gap:8,alignItems:'center'}}>
                <div style={{display:'flex',flexDirection:'column'}}>
                  <label style={{fontSize:12}}>Batch size</label>
                  <input type="number" value={semanticBatchSize} onChange={e=>setSemanticBatchSize(Number(e.target.value))} style={{width:100}} />
                </div>
                <label style={{display:'flex',alignItems:'center',gap:6}}>
                  <input type="checkbox" checked={semanticRequireContentMatch} onChange={e=>setSemanticRequireContentMatch(Boolean(e.target.checked))} />
                  Bật lọc hai lớp
                </label>
                <label style={{display:'flex',alignItems:'center',gap:6}}>
                  <input type="checkbox" checked={showDebug} onChange={e=>setShowDebug(Boolean(e.target.checked))} />
                  Hiển thị debug (scores/diagnostics)
                </label>
              </div>
            </div>

            <div style={{display:'flex',gap:8}}>
              <button onClick={()=>doSearch()} disabled={isSearching || !(queryText || '').trim()}>{isSearching ? 'Đang tìm...' : `Tìm`}</button>
              <button onClick={()=>setShowSaveModal(true)}>Lưu truy vấn</button>
            </div>
          </div>
        </div>

        {/* Right: results + saved */}
        <div style={{flex:1, minWidth:320}}>
          <div style={{marginBottom:12}}>
            <h4>Kết quả</h4>
            {(
              (selectedCategory?.id ? results.filter((r:any)=>r.content) : results)
            ).map((r:any)=> (
              <div key={String(r.id)} style={{borderBottom:'1px solid #eee',padding:8,cursor:'pointer'}} onClick={()=>setSelectedResult(r)}>
                <div>
                  <strong>{r.payload?.title || r.content?.title || r.payload?.vector_title || 'Không có tiêu đề'}</strong>
                  {' '}— score: {Math.round((r.score||0)*1000)/1000}
                </div>
                <div style={{fontSize:13,color:'#333'}}>
                  { (r.payload?.vector_content && String(r.payload.vector_content).trim()) ? String(r.payload.vector_content).slice(0,200)
                    : (r.content?.content ? r.content.content.slice(0,200) : (r.payload?.content || r.payload?.text || '').slice(0,200)) }
                </div>
                {showDebug && (
                  <div style={{marginTop:8,fontSize:12,color:'#666'}}>
                    <div>Hit score: {typeof r.score === 'number' ? (Math.round(r.score*10000)/10000) : String(r.score)}</div>
                    {r.payload?.diagnostics && (
                      <div style={{marginTop:6}}>
                        <div><strong>Diagnostics</strong></div>
                        <div>duration_ms: {r.payload.diagnostics?.duration_ms ?? '-'}, snippets: {r.payload.diagnostics?.snippets_count ?? '-'}, threshold: {r.payload.diagnostics?.threshold ?? '-'}, matches_count: {r.payload.diagnostics?.matches_count ?? '-'}</div>
                        {Array.isArray(r.payload.diagnostics?.sample_sims) && (
                          <div>sample_sims: {(r.payload.diagnostics.sample_sims||[]).map((s:any)=>Math.round(s*10000)/10000).join(', ')}</div>
                        )}
                      </div>
                    )}
                    {Array.isArray(r.payload?.similarities) && (
                      <div style={{marginTop:6}}>Similarities: { (r.payload.similarities||[]).slice(0,5).map(s=>Math.round(s*10000)/10000).join(', ') }</div>
                    )}
                    {Array.isArray(r.payload?.detailed) && (
                      <div style={{marginTop:6}}>
                        <div><strong>Detailed</strong></div>
                        <div style={{fontSize:12,color:'#444'}}>
                          {(r.payload.detailed||[]).slice(0,10).map((it:any, idx:number) => (
                            <div key={idx}>[{it.index}] {String(it.excerpt).slice(0,80)} — score: {Math.round((it.score||0)*10000)/10000} — match: {it.match ? 'yes' : 'no'}</div>
                          ))}
                        </div>
                      </div>
                    )}
                    {/* fallback: small payload preview */}
                    <div style={{marginTop:6,whiteSpace:'pre-wrap',maxHeight:120,overflow:'auto',background:'#fafafa',padding:6,borderRadius:4}}>
                      {JSON.stringify({ diagnostics: r.payload?.diagnostics, similarities: r.payload?.similarities, detailed: (r.payload?.detailed||[]).slice(0,10) }, null, 2).slice(0,1200)}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div>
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
        </div>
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
          <div style={{marginBottom:8}}><strong>Tiêu đề:</strong> {selectedResult.payload?.title || selectedResult.content?.title || selectedResult.payload?.vector_title || '—'}</div>
          <div style={{marginBottom:8}}><strong>Danh mục:</strong> {selectedResult.category_name || selectedResult.content?.category_name || selectedResult.payload?.category_name || selectedResult.content?.category_id || selectedResult.payload?.category_id || '—'}</div>
          <div style={{marginTop:8}}><strong>Câu hỏi:</strong>
            <div style={{marginTop:6,whiteSpace:'pre-wrap',lineHeight:1.5,color:'#111'}}>
              { selectedResult.content?.question || selectedResult.payload?.question || '—' }
            </div>
          </div>
          <div style={{marginTop:8}}><strong>Bối cảnh:</strong>
            <div style={{marginTop:6,whiteSpace:'pre-wrap',lineHeight:1.5,color:'#444'}}>
              { selectedResult.content?.context || selectedResult.payload?.context || '—' }
            </div>
          </div>
          <div style={{marginTop:8}}><strong>Nội dung:</strong>
            <div style={{marginTop:6,whiteSpace:'pre-wrap',lineHeight:1.5}}>
              { selectedResult.payload?.vector_content || selectedResult.content?.content || selectedResult.payload?.content || selectedResult.payload?.text || '—' }
            </div>
          </div>
        </Modal>
      )}

    </div>
  )
}
