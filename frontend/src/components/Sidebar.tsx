import React from 'react'

type Props = { page: string; onNavigate: (p:string)=>void }

export default function Sidebar({page,onNavigate}:Props){
  const nav = [
    {key:'collections',label:'Bộ sưu tập'},
    {key:'categories',label:'Danh mục'},
    {key:'contents',label:'Nội dung'},
    {key:'research',label:'Nghiên cứu'},
  ]
  return (
    <div style={{width:260,background:'#0f172a',color:'#fff',padding:16}}>
      <h2 style={{marginTop:0}}>ringmini</h2>
      <nav>
        <ul style={{listStyle:'none',padding:0,margin:0}}>
          {nav.map(n=> (
            <li key={n.key} style={{padding:'8px 0',cursor:'pointer',opacity: n.key===page?1:0.8,fontWeight: n.key===page?700:400}} onClick={()=>onNavigate(n.key)}>{n.label}</li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
