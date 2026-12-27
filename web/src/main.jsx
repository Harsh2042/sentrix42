import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { installDemoRuntime, IS_DEMO_MODE } from './lib/demoRuntime.js';

if (IS_DEMO_MODE) {
  installDemoRuntime();
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
