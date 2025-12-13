import React from 'react'
import useCollectionStore from '@/stores/collectionStore'

export default function ContentsPage(){
  const selectedId = useCollectionStore((s:any) => s.selectedId)
  return (
    <div>
      <h3>Contents</h3>
      <div>Selected collection ID: {selectedId || '(none selected)'}</div>
      <div style={{marginTop:12}}>Contents UI (TBD)</div>
    </div>
  )
}
