import React from 'react'
import Sidebar from './components/Sidebar'
import Header from './components/Header'
import { Routes, Route, Outlet, Navigate } from 'react-router-dom'
import CollectionsPage from './pages/CollectionsPage'
import CategoriesPage from './pages/CategoriesPage'
import ContentsPage from './pages/ContentsPage'
import CreateContentPage from './pages/CreateContentPage'
import ResearchPage from './pages/ResearchPage'
import StatisticsPage from './pages/StatisticsPage'
import ChatPage from './pages/ChatPage'
import HistoryPage from './pages/HistoryPage'
import SettingsPage from './pages/SettingsPage'
import SampleQuestionsPage from './pages/SampleQuestionsPage'

function Layout(){
  return (
    <div style={{display:'flex',height:'100vh',flexDirection:'column'}}>
      <Header />
      <div style={{display:'flex',flex:1}}>
          <Sidebar />
          <div style={{flex:1}}>
            <div className="page-container">
              <Outlet />
            </div>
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
        <Route path="chat" element={<ChatPage/>} />
        <Route path="history" element={<HistoryPage/>} />
        <Route path="sample-questions" element={<SampleQuestionsPage/>} />
        <Route path="settings" element={<SettingsPage/>} />
        <Route path="stats" element={<StatisticsPage/>} />
      </Route>
    </Routes>
  )
}
