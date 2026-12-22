import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles/base.css';
import './styles/shell.css';
import App from './App';
import './styles/pob.css';
import './styles/motion.css';
import './styles/obsidian.css';

registerSW({ immediate: true });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
