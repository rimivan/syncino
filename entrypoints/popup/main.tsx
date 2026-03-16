import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/globals.css';
import { App } from '@/entrypoints/popup/App';

const rootNode = document.getElementById('root');

if (!rootNode) {
  throw new Error('Missing #root container for popup.');
}

createRoot(rootNode).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
