import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const demoLastOpenedAt = new Date(Date.now() - 2 * 60 * 60_000).toISOString();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.DEV ? (
      <App user={{ name: 'Alex Morgan' }} lastOpenedAt={demoLastOpenedAt} />
    ) : (
      <App mode="live" />
    )}
  </StrictMode>,
);
