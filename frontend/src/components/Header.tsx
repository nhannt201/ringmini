import React from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/api'
import { useCollectionStore } from '@/stores/collectionStore'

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
  const setSelected = useCollectionStore((s:any) => s.setSelected)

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

  const hasCollections = Array.isArray(cols) && cols.length > 0

  return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'8px 16px',borderBottom:'1px solid #eee'}}>
      <div style={{display:'flex',alignItems:'center',gap:12}}>
        <h1 style={{margin:0,fontSize:18}}>ringmini</h1>
        <select value={selectedId} onChange={e=>{ try{ setSelectedByIdFromList(e.target.value, cols) }catch{} }} disabled={!hasCollections}>
          {!hasCollections ? (
            <option value="">-- Không có bộ sưu tập --</option>
          ) : null}
          {hasCollections && cols.map((c:any)=> (
            <option key={c.id} value={String(c.id)}>{c.name} ({c.type})</option>
          ))}
        </select>
      </div>
      <div style={{display:'flex',alignItems:'center',gap:12}}>
        <HealthDot ok={health?.mariadb} label="MariaDB" />
        <HealthDot ok={health?.qdrant} label="Qdrant" />
        <HealthDot ok={health?.ollama} label="Ollama" />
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
