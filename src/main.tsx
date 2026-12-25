import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './styles/workbench.css';
import {
  AppErrorBoundary,
  installGlobalErrorHandlers,
} from './features/errors/GlobalErrorBell';

// Disable native Tauri / WebView2 browser context menu globally;
// custom in-app context menus still handle their own onContextMenu events.
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

installGlobalErrorHandlers();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
