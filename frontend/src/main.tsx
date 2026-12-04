import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const demoLastOpenedAt = new Date(Date.now() - 2 * 60 * 60_000).toISOString();

const demoOpenings = Array.from({ length: 10 }, (_, index) => ({
  id: `demo-${index}`,
  at: new Date(
    Date.parse(demoLastOpenedAt) - index * 3 * 60 * 60_000,
  ).toISOString(),
  by:
    index % 2 === 0
      ? { name: 'Jamie Morgan', email: 'jamie@example.com' }
      : { name: 'Alex Morgan', email: 'alex@example.com' },
}));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.DEV ? (
      <App
        user={{ name: 'Alex Morgan' }}
        lastOpenedAt={demoLastOpenedAt}
        openingHistory={demoOpenings}
        lastOpenedBy={{ name: 'Jamie Morgan', email: 'jamie@example.com' }}
      />
    ) : (
      <App mode="live" />
    )}
  </StrictMode>,
);
