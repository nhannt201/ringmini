import { useCollectionStore } from '@/stores/collectionStore'
import React from 'react'

// Backwards-compatible shim: forward to Zustand store
export function SelectedCollectionProvider({ children }: { children: React.ReactNode }){
  return <>{children}</>
}

export function useSelectedCollection(){
  const selectedId = useCollectionStore((s:any) => s.selectedId)
  const setSelectedId = useCollectionStore((s:any) => s.setSelectedId)
  return { selectedId, setSelectedId }
}

export default null
