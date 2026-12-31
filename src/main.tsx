import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { attemptStaleChunkReload } from './lib/chunkRecovery';
import './index.css';

// Recover once if a long-idle tab requests a lazy chunk replaced by a newer deploy.
window.addEventListener('vite:preloadError', (event) => {
  if (attemptStaleChunkReload()) {
    event.preventDefault();
  }
});

createRoot(document.getElementById('root')!).render(<App />);
