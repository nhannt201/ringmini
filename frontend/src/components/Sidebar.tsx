import React from 'react'
import { NavLink } from 'react-router-dom'

export default function Sidebar(){
  const nav = [
    {to:'/collections',label:'Bộ sưu tập'},
    {to:'/categories',label:'Danh mục'},
    {to:'/contents',label:'Nội dung'},
    {to:'/research',label:'Nghiên cứu'},
  ]
  return (
    <div style={{width:260,background:'#0f172a',color:'#fff',padding:16}}>
      <h2 style={{marginTop:0}}>ringmini</h2>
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
