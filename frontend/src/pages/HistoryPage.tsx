import React, { useEffect, useState } from 'react'
import api from '@/api'

export default function HistoryPage(){
  const [history, setHistory] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const total = history.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  useEffect(()=>{ if (page > totalPages) setPage(totalPages) }, [totalPages])

  useEffect(()=>{ (async ()=>{
    try{
      setLoading(true)
      const r = await api.get('/chat/history')
      setHistory(r.data || [])
    }catch(e){}
    finally{ setLoading(false) }
  })() }, [])

  async function deleteHistory(id:number){
    if (!confirm('Xóa mục này?')) return
    try{ await api.delete('/chat/history/' + id); setHistory(h=>h.filter(x=>x.id !== id)) }catch(e){ alert('Delete failed') }
  }

  return (
    <div style={{padding:12}}>
      <h2>Lịch sử câu hỏi công khai</h2>
      {loading ? <div>Đang tải...</div> : null}
      {history.length === 0 ? (
        <div>Không có lịch sử.</div>
      ) : (
        <div style={{display:'flex',flexDirection:'column',gap:8}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <div>
              Hiển thị {((page-1)*pageSize)+1} - {Math.min(page*pageSize, total)} / {total}
            </div>
            <div style={{display:'flex',gap:8,alignItems:'center'}}>
              <label>Trang: </label>
              <button onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={page===1}>‹</button>
              <div style={{minWidth:40,textAlign:'center'}}>{page} / {totalPages}</div>
              <button onClick={()=>setPage(p=>Math.min(totalPages,p+1))} disabled={page===totalPages}>›</button>
              <select value={pageSize} onChange={e=>{ setPageSize(Number(e.target.value)); setPage(1) }} style={{marginLeft:12}}>
                <option value={10}>10 / trang</option>
                <option value={25}>25 / trang</option>
                <option value={50}>50 / trang</option>
              </select>
              <button style={{marginLeft:12,color:'#c00'}} onClick={async ()=>{
                if (!confirm('Xóa toàn bộ lịch sử?')) return
                try{
                  await api.delete('/chat/history')
                  setHistory([])
                  setPage(1)
                  alert('Đã xóa toàn bộ lịch sử')
                }catch(e){ alert('Xóa thất bại') }
              }}>Xóa tất cả</button>
            </div>
          </div>

          {history.slice((page-1)*pageSize, page*pageSize).map(h => (
            <div key={h.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:8,border:'1px solid #eee',borderRadius:6}}>
              <div style={{flex:1}}>{h.query}</div>
              <div style={{display:'flex',gap:8}}>
                <button onClick={()=>{ navigator.clipboard?.writeText(h.query); alert('Đã sao chép') }}>Sao chép</button>
                <button onClick={()=>{ window.location.href = '/chat?q=' + encodeURIComponent(h.query) }}>Mở</button>
                <button onClick={()=>deleteHistory(h.id)} style={{color:'#c00'}}>Xóa</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
