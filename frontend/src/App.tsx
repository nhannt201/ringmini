import React, { useState } from 'react'
import Sidebar from './components/Sidebar.js'
import Header from './components/Header.js'
import CollectionsPage from './pages/CollectionsPage.js'
import CategoriesPage from './pages/CategoriesPage.js'
import ContentsPage from './pages/ContentsPage.js'
import ResearchPage from './pages/ResearchPage.js'

export default function App(){
  const [page, setPage] = useState('collections')
  return (
    <div style={{display:'flex',height:'100vh',flexDirection:'column'}}>
      <Header />
      <div style={{display:'flex',flex:1}}>
        <Sidebar page={page} onNavigate={setPage} />
        <div style={{flex:1,padding:16}}>
          {page === 'collections' && <CollectionsPage />}
          {page === 'categories' && <CategoriesPage />}
          {page === 'contents' && <ContentsPage />}
          {page === 'research' && <ResearchPage />}
        </div>
      </div>
    </div>
  )
}
