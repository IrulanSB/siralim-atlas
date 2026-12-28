import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/base.css';
import './styles/shell.css';
import App from './App';
import { UpdatePrompt } from './components/UpdatePrompt';
import './styles/pob.css';
import './styles/motion.css';
import './styles/obsidian.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <UpdatePrompt />
  </React.StrictMode>,
);
