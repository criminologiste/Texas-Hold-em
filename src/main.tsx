import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './experience.css';
import './landscape.css';
import './showdown.css';
import './equity.css';
import './registration.css';
import './usability.css';
import './soundboard.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
