import React from 'react'
import { DotLottieReact } from '@lottiefiles/dotlottie-react'

type LogoProps = { size?: number, autoplay?: boolean, loop?: boolean }

export default function Logo({ size = 40, autoplay = true, loop = true }: LogoProps){
  let animUrl = ''
  try {
    animUrl = new URL('../assets/ringmini.lottie', import.meta.url).href
  } catch (e) {
    animUrl = '/assets/ringmini.lottie'
  }

  return (
    <div className="rm-logo" style={{width:size, height:size}}>
      <DotLottieReact key={`${String(autoplay)}-${String(loop)}`} src={animUrl} autoplay={autoplay} loop={loop} style={{width:'100%',height:'100%'}} />
    </div>
  )
}
