import React from 'react'
import useCollectionStore from '@/stores/collectionStore'

export default function CategoriesPage(){
  const selectedId = useCollectionStore((s:any) => s.selectedId)
  return (
    <div>
      <h3>Categories</h3>
      <div>Selected collection ID: {selectedId || '(none selected)'}</div>
      <div style={{marginTop:12}}>Categories UI (TBD)</div>
    </div>
  )
}
