import { createRoot } from 'react-dom/client'
import { App } from './App'
import './fonts.css'
import './tokens.css'
import './styles.css'
// Licenze dei font spediti con l'app (SIL OFL 1.1 le richiede).
import './assets/fonts/iosevka-OFL.txt?url'
import './assets/fonts/jetbrains-mono-OFL.txt?url'

createRoot(document.getElementById('root')!).render(<App />)
