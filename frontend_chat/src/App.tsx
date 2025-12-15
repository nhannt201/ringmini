import React from 'react'
import Chat from './components/Chat'

export default function App(){
  return (
    <div className="app">
      <div className="container">
        <Chat />
      </div>
      <div className="footer">
        Nhẫn Nhỏ là sản phẩm thử nghiệm — có thể còn sai sót. Vui lòng kiểm tra thông tin trước khi sử dụng.
      </div>
    </div>
  )
}
