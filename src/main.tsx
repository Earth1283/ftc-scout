import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { installNativeTooltipBlocker } from './utils/suppressNativeTooltips';

installNativeTooltipBlocker();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
