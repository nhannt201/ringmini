import React from 'react'
import Logo from './Logo'
import PromptInput from './PromptInput'

export default function EmptyPrompt({ input, setInput, onSend, loading, maxQuestionLength }:
  { input: string, setInput: (s:string)=>void, onSend: ()=>void, loading: boolean, maxQuestionLength: number }){


  return (
    <div className="chat-shell empty">
      <div style={{textAlign:'center',width:'100%'}}>
        <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:12}}>
          <div style={{width:220,height:220,display:'flex',alignItems:'center',justifyContent:'center'}}>
            <Logo size={220} />
          </div>
          <div style={{fontSize:28,fontWeight:700}}>Xin chào, tôi là Nhẫn Mini.</div>
          <div style={{fontSize:16,color:'#666',marginBottom:8}}>Tôi có thể giúp gì cho bạn hôm nay?</div>
        </div>

        <div style={{display:'flex',gap:8,justifyContent:'center',width:'100%',maxWidth:900,margin:'20px auto 0'}}>
          <div style={{flex:1,minWidth:0}}>
            <PromptInput value={input} setValue={setInput} onSend={onSend} loading={loading} maxQuestionLength={maxQuestionLength} placeholder="Hỏi Ringmini" />
          </div>
        </div>
      </div>
    </div>
  )
}
