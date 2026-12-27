import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

if (typeof window !== 'undefined') {
  if (window.location.hash === '#launcher') {
    document.documentElement.classList.add('launcher-window');
  } else if (window.location.hash === '#notification') {
    document.documentElement.classList.add('notification-window');
  } else if (
    window.location.hash.startsWith('#window?') &&
    window.location.hash.includes('transparent=1')
  ) {
    document.documentElement.classList.add('transparent-child-window');
  }
}

createRoot(document.getElementById('root')!).render(<App />);
