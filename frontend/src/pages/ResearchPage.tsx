import React from 'react'
import useCollectionStore from '@/stores/collectionStore'

export default function ResearchPage(){
  const selectedId = useCollectionStore((s:any) => s.selectedId)
  return (
    <div>
      <h3>Research</h3>
      <div>Selected collection ID: {selectedId || '(none selected)'}</div>
      <div style={{marginTop:12}}>Research UI (TBD)</div>
    </div>
  )
}
