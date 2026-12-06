import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/roboto'
import '@fontsource-variable/noto-sans-sc'
import '@fontsource-variable/roboto-mono'
import App from './App'
import './i18n'
import './styles/globals.css'
import './styles/workbench.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
