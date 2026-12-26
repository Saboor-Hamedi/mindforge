import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './styles/workbench.css';
import {
  AppErrorBoundary,
  installGlobalErrorHandlers,
} from './features/errors/GlobalErrorBell';
import { hydrateAppConfig } from './utils/appConfigStore';
import { hydrateFileHistory } from './utils/fileHistory';

// Disable native Tauri / WebView2 browser context menu globally;
// custom in-app context menus still handle their own onContextMenu events.
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

installGlobalErrorHandlers();

void Promise.all([hydrateAppConfig(), hydrateFileHistory()]).finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </React.StrictMode>
  );

  // Smoothly dismiss the instant HTML boot loader right after React paints its first frame
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const loader = document.getElementById('mf-boot-loader');
      if (loader) {
        loader.classList.add('mf-boot-hidden');
        window.setTimeout(() => loader.remove(), 260);
      }
    });
  });
});
