import React from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/api'

export default function StatisticsPage(){
  const { data, isLoading } = useQuery({ queryKey: ['stats'], queryFn: async ()=>{ const r = await api.get('/stats'); return r.data } })
  if (isLoading) return <div>Loading...</div>
  const totals = data?.totals || {}
  const collections = data?.collections || []
  const topKeywords = data?.topKeywords || []
  return (
    <div>
      <h3>Thống kê</h3>
      <div style={{display:'flex',gap:16}}>
        <div style={{padding:12,border:'1px solid #ddd'}}>
          <div>Tổng bộ sưu tập</div>
          <div style={{fontSize:20,fontWeight:600}}>{totals.total_collections ?? 0}</div>
        </div>
        <div style={{padding:12,border:'1px solid #ddd'}}>
          <div>Tổng danh mục</div>
          <div style={{fontSize:20,fontWeight:600}}>{totals.total_categories ?? 0}</div>
        </div>
        <div style={{padding:12,border:'1px solid #ddd'}}>
          <div>Tổng nội dung</div>
          <div style={{fontSize:20,fontWeight:600}}>{totals.total_contents ?? 0}</div>
        </div>
      </div>

      <h4 style={{marginTop:16}}>Bộ sưu tập</h4>
      <table style={{width:'100%',borderCollapse:'collapse'}}>
        <thead><tr><th>ID</th><th>Tên</th><th>Type</th><th>Số danh mục</th><th>Số nội dung</th></tr></thead>
        <tbody>
          {collections.map((c:any)=>(
            <tr key={c.id}><td>{c.id}</td><td>{c.name}</td><td>{c.type}</td><td>{c.categories_count}</td><td>{c.contents_count}</td></tr>
          ))}
        </tbody>
      </table>

      <h4 style={{marginTop:16}}>Từ khóa hàng đầu</h4>
      <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
        {topKeywords.map((k:any)=>(
          <div key={k.keyword} style={{padding:8,border:'1px solid #eee',borderRadius:6}}>{k.keyword} ({k.count})</div>
        ))}
      </div>
    </div>
  )
}
