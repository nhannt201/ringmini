import React from 'react'
import Sidebar from './components/Sidebar.js'
import Header from './components/Header.js'
import { Routes, Route, Outlet, Navigate } from 'react-router-dom'
import CollectionsPage from './pages/CollectionsPage.js'
import CategoriesPage from './pages/CategoriesPage.js'
import ContentsPage from './pages/ContentsPage.js'
import CreateContentPage from './pages/CreateContentPage.js'
import ResearchPage from './pages/ResearchPage.js'
import StatisticsPage from './pages/StatisticsPage'

function Layout(){
  return (
    <div style={{display:'flex',height:'100vh',flexDirection:'column'}}>
      <Header />
      <div style={{display:'flex',flex:1}}>
        <Sidebar />
        <div style={{flex:1,padding:16}}>
          <Outlet />
        </div>
      </div>
    </div>
  )
}

export default function App(){
  return (
    <Routes>
      <Route path="/" element={<Layout/>}>
        <Route index element={<Navigate to="/collections" replace />} />
        <Route path="collections" element={<CollectionsPage/>} />
        <Route path="categories" element={<CategoriesPage/>} />
        <Route path="contents" element={<ContentsPage/>} />
        <Route path="contents/new" element={<CreateContentPage/>} />
        <Route path="research" element={<ResearchPage/>} />
        <Route path="stats" element={<StatisticsPage/>} />
      </Route>
    </Routes>
  )
}
