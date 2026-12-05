import { createRoot } from 'react-dom/client'
import { App } from './App'
import './fonts.css'
import './tokens.css'
import './styles.css'
// Licenza del font del terminale: spedita con l'app (SIL OFL 1.1 la richiede).
import './assets/fonts/OFL.txt?url'

createRoot(document.getElementById('root')!).render(<App />)
