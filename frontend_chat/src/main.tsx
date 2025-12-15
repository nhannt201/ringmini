import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './theme.css'
import './styles.css'

// Inject Google Fonts (Rubik) for consistent typography and lottie-player script
if (typeof document !== 'undefined') {
	const fontLinkId = 'gf-rubik'
	if (!document.getElementById(fontLinkId)) {
		const l = document.createElement('link')
		l.id = fontLinkId
		l.rel = 'stylesheet'
		l.href = 'https://fonts.googleapis.com/css2?family=Rubik:wght@300;400;500;700;900&display=swap'
		document.head.appendChild(l)
	}

	const scriptId = 'lottie-player-script'
	if (!document.getElementById(scriptId)) {
		const s = document.createElement('script')
		s.id = scriptId
		s.src = 'https://unpkg.com/@lottiefiles/lottie-player@latest/dist/lottie-player.js'
		s.async = true
		document.head.appendChild(s)
	}
}

const root = createRoot(document.getElementById('root')!)
root.render(<App />)
