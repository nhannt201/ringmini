import React from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/api'
import { useCollectionStore } from '@/stores/collectionStore'
import useCategoryStore from '@/stores/categoryStore'
import { toast } from 'react-hot-toast'

export default function Header(){
  const { data: cols } = useQuery({
    queryKey: ['collections'],
    queryFn: async ()=>{
      const r = await api.get('/collections')
      return r.data
    }
  })

  const { data: health } = useQuery({
    queryKey: ['health'],
    queryFn: async ()=>{
      const r = await api.get('/health')
      return r.data
    },
    refetchInterval: 5000,
  })

  const selectedId = useCollectionStore((s:any) => s.selectedId)
  const selected = useCollectionStore((s:any) => s.selected)
  const setSelectedByIdFromList = useCollectionStore((s:any) => s.setSelectedByIdFromList)
  const catSelectedId = useCategoryStore((s:any) => s.selectedId)
  const setCatSelectedByIdFromList = useCategoryStore((s:any) => s.setSelectedByIdFromList)

  // if no saved selection but collections exist, default to first; also try to resolve selected object
  React.useEffect(()=>{
    if (Array.isArray(cols) && cols.length > 0) {
      if ((!selectedId || selectedId === '')){
        try { setSelectedByIdFromList(String(cols[0].id), cols) } catch {}
      } else {
        // try resolve existing id into selected object
        try { setSelectedByIdFromList(selectedId, cols) } catch {}
      }
    } else {
      // no collections available -> clear selection to avoid stale saved id
      try { useCollectionStore.getState().clearSelectedId() } catch (e) {}
    }
  }, [cols])

  // fetch categories for current selected collection to populate category select
  const { data: categories } = useQuery({
    queryKey: ['categories', selected?.id || 'none'],
    enabled: !!selected?.id,
    queryFn: async ()=>{
      const r = await api.get('/categories', { params: { collectionId: selected?.id } })
      return r.data
    }
  })

  React.useEffect(()=>{
    if (Array.isArray(categories) && categories.length > 0){
      if (!catSelectedId || catSelectedId === ''){
        try{ setCatSelectedByIdFromList(String(categories[0].id), categories) }catch{}
      } else {
        try{ setCatSelectedByIdFromList(catSelectedId, categories) }catch{}
      }
    } else {
      try{ useCategoryStore.getState().clearSelectedId() }catch{}
    }
  }, [categories])

  const hasCollections = Array.isArray(cols) && cols.length > 0
  const totalContentsAll = Array.isArray(categories) && categories.length > 0 ? categories.reduce((s:any,c:any)=>s + (Number(c.contents_count||0)), 0) : (selected?.contents_count || 0)

  return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'8px 16px',borderBottom:'1px solid #eee'}}>
      <div style={{display:'flex',alignItems:'center',gap:12}}>
        <div style={{fontSize:18,fontWeight:700}}>Ringmini</div>
        <select value={selectedId} onChange={e=>{ try{ setSelectedByIdFromList(e.target.value, cols) }catch{} }} disabled={!hasCollections}>
          {!hasCollections ? (
            <option value="">-- Không có bộ sưu tập --</option>
          ) : null}
          {hasCollections && cols.map((c:any)=> (
            <option key={c.id} value={String(c.id)}>{c.name} ({c.type})</option>
          ))}
        </select>
        <select value={catSelectedId} onChange={e=>{ try{ setCatSelectedByIdFromList(e.target.value, categories); toast.success('Đã lưu danh mục') }catch{} }} disabled={!selected || !Array.isArray(categories) || categories.length===0}>
          <option value="">Tất cả {typeof totalContentsAll === 'number' ? `(${totalContentsAll})` : ''}</option>
          {!selected || !Array.isArray(categories) || categories.length===0 ? (
            <option value="">-- Không có danh mục --</option>
          ) : null}
          {Array.isArray(categories) && categories.map((c:any)=> (
            <option key={c.id} value={String(c.id)}>{c.name} {typeof c.contents_count === 'number' ? `(${c.contents_count})` : ''}</option>
          ))}
        </select>
      </div>
      <div style={{display:'flex',alignItems:'center',gap:12}}>
        <HealthDot ok={health?.mariadb} label="MariaDB" />
        <HealthDot ok={health?.qdrant} label="Qdrant" />
        <HealthDot ok={health?.ollama} label="Ollama" />
        <HealthDot ok={health?.redis} label="Redis" />
        <button className="button" style={{marginLeft:8}} onClick={async ()=>{
          try {
            if (!confirm('Xác nhận dọn toàn bộ cache Redis và Qdrant public_chat_cache?')) return;
            const res = await api.post('/admin/clear-all-cache');
            if (res.data && res.data.ok) {
              const r = res.data;
              toast.success('Đã dọn cache. Redis: ' + (r.redisDeleted || 0) + ', Qdrant dropped: ' + String(!!r.qdrantCollectionDropped));
            } else {
              toast.error('Dọn cache thất bại');
            }
          } catch (e:any) {
            const detail = e?.response?.data?.error || e?.message || 'unknown';
            toast.error('Lỗi khi dọn cache: ' + detail);
          }
        }}>Dọn cache</button>
      </div>
    </div>
  )
}

function HealthDot({ok, label}:{ok?:boolean,label:string}){
  const color = ok ? '#10b981' : '#ef4444'
  return (
    <div style={{display:'flex',alignItems:'center',gap:8}}>
      <div style={{width:10,height:10,borderRadius:6,background:color}} />
      <div style={{fontSize:12,color:'#333'}}>{label}</div>
    </div>
  )
}
