import '@luzixu/harmonyos-sans/wght.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

if (typeof window !== 'undefined') {
  const hash = window.location.hash;
  if (hash === '#launcher') {
    document.documentElement.classList.add('launcher-window');
  } else if (hash === '#notification') {
    document.documentElement.classList.add('notification-window');
  } else if (hash === '#tray-menu') {
    document.documentElement.classList.add('tray-menu-window');
  } else if (hash === '#screen-overlay' || hash.startsWith('#screen-overlay?')) {
    document.documentElement.classList.add('screen-overlay-window');
  } else if (hash.startsWith('#window?') && hash.includes('transparent=1')) {
    document.documentElement.classList.add('transparent-child-window');
  }
}

createRoot(document.getElementById('root')!).render(<App />);
