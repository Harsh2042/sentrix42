import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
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
