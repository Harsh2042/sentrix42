import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/archivo/latin-600.css';
import '@fontsource/archivo/latin-700.css';
import '@fontsource/archivo/latin-800.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import './index.css';
import App from './App.jsx';

async function start() {
  // Dynamic import keeps demoRuntime.js completely out of the real app bundle.
  if (import.meta.env.VITE_DEMO_MODE === 'true') {
    const { installDemoRuntime } = await import('./lib/demoRuntime.js');
    installDemoRuntime();
  }
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

start();
