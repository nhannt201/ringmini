import React from 'react'
import { NavLink } from 'react-router-dom'

export default function Sidebar(){
  const nav = [
    {to:'/collections',label:'Bộ sưu tập'},
    {to:'/categories',label:'Danh mục'},
    {to:'/contents',label:'Nội dung'},
    {to:'/research',label:'Nghiên cứu'},
    {to:'/chat',label:'Chat'},
    {to:'/history',label:'Lịch sử hỏi'},
    {to:'/sample-questions',label:'Câu hỏi mẫu'},
    {to:'/settings',label:'Cài đặt'},
    {to:'/stats',label:'Thống kê'},
  ]
  return (
    <div style={{width:200,background:'#0f172a',color:'#fff',padding:12}}>
      <nav>
        <ul style={{listStyle:'none',padding:0,margin:0}}>
          {nav.map(n=> (
            <li key={n.to} style={{padding:'8px 0'}}>
              <NavLink to={n.to} style={({isActive})=>({color:'#fff',textDecoration:'none',opacity:isActive?1:0.85,fontWeight:isActive?700:400})}>{n.label}</NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
