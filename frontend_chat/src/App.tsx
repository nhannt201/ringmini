import React from 'react'
import Chat from './components/Chat'

export default function App(){
  return (
    <div className="app">
      <div className="header">
        <div style={{fontWeight:700}}>Nhẫn Mini — Chat</div>
        <div style={{fontSize:12,color:'#666'}}>Public demo</div>
      </div>
      <div className="container">
        <Chat />
      </div>
    </div>
  )
}
