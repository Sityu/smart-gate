/* global document, DOMParser, location, Response */
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { authPage } from '../../src/auth/page';

vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: vi.fn(async () => ({ id: 'registration-proof' })),
  startAuthentication: vi.fn(async () => ({ id: 'login-proof' })),
}));

let profileName = null;
let profileFailure = false;
const requests = vi.fn(async (path) => {
  if (path === '/api/v1/me')
    return Response.json({ user: { name: profileName } });
  if (path === '/api/v1/auth/profile' && profileFailure)
    return Response.json({ error: 'INVALID_NAME' }, { status: 400 });
  return Response.json({});
});

beforeEach(async () => {
  vi.resetModules();
  profileName = null;
  profileFailure = false;
  requests.mockClear();
  vi.stubGlobal('fetch', requests);
  vi.stubGlobal('location', { hash: '', pathname: '/auth', replace: vi.fn() });
  const html = await authPage().text();
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    'text/html',
  ).body.innerHTML;
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('sends the entered registration name with the passkey proof', async () => {
  location.hash = '#invite=fixture';
  await import('../../src/auth/client.js');
  fireEvent.input(screen.getByRole('textbox', { name: /your name/i }), {
    target: { value: ' Éva ' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create passkey' }));
  await waitFor(() => expect(location.replace).toHaveBeenCalledWith('/'));
  const [, options] = requests.mock.calls.find(([path]) =>
    path.endsWith('register/verify'),
  );
  expect(JSON.parse(options.body)).toEqual({
    id: 'registration-proof',
    name: 'Éva',
  });
});

it('offers existing users a name, keeps failed edits visible, and saves before navigating', async () => {
  await import('../../src/auth/client.js');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with passkey' }));
  await screen.findByRole('button', { name: 'Save and continue' });
  expect(location.replace).not.toHaveBeenCalled();
  fireEvent.input(screen.getByRole('textbox', { name: /your name/i }), {
    target: { value: 'Éva' },
  });
  profileFailure = true;
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      /up to 80 characters/i,
    ),
  );
  expect(location.replace).not.toHaveBeenCalled();
  profileFailure = false;
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  await waitFor(() => expect(location.replace).toHaveBeenCalledWith('/'));
});

it('lets an existing user skip the optional name', async () => {
  await import('../../src/auth/client.js');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with passkey' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Skip for now' }));
  expect(location.replace).toHaveBeenCalledWith('/');
  expect(requests.mock.calls.some(([path]) => path.endsWith('/profile'))).toBe(
    false,
  );
});

it('returns users with a saved name directly to gate control', async () => {
  profileName = 'Éva';
  await import('../../src/auth/client.js');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with passkey' }));
  await waitFor(() => expect(location.replace).toHaveBeenCalledWith('/'));
  expect(
    screen.queryByRole('button', { name: 'Save and continue' }),
  ).not.toBeInTheDocument();
});
