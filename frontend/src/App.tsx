import React, { useState } from 'react'
import Sidebar from './components/Sidebar.js'
import Header from './components/Header.js'
import CollectionsPage from './pages/CollectionsPage.js'

export default function App(){
  const [page, setPage] = useState('collections')
  return (
    <div style={{display:'flex',height:'100vh',flexDirection:'column'}}>
      <Header />
      <div style={{display:'flex',flex:1}}>
        <Sidebar page={page} onNavigate={setPage} />
        <div style={{flex:1,padding:16}}>
          {page === 'collections' && <CollectionsPage />}
          {page === 'categories' && <div>Categories page (TBD)</div>}
          {page === 'contents' && <div>Contents page (TBD)</div>}
          {page === 'research' && <div>Research page (TBD)</div>}
        </div>
      </div>
    </div>
  )
}
