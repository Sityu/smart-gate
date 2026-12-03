import {
  startRegistration,
  startAuthentication,
} from '@simplewebauthn/browser';
const output = document.querySelector('#result');
const buttons = [...document.querySelectorAll('button')];
let invitation = new URLSearchParams(location.hash.slice(1)).get('invite');
history.replaceState(null, '', location.pathname);
document.querySelector('#enroll').hidden = !invitation;
async function request(path, body) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Request failed');
  return result;
}
async function showSession() {
  const me = await request('/api/v1/me');
  output.textContent = `Signed in as ${me.user.email}. Read-only mock access.`;
}
async function run(action) {
  buttons.forEach((button) => (button.disabled = true));
  try {
    await action();
  } catch (error) {
    output.textContent =
      error.name === 'NotAllowedError'
        ? 'Passkey operation cancelled or unavailable. Please try again.'
        : error.message;
  } finally {
    buttons.forEach((button) => (button.disabled = false));
  }
}
document.querySelector('#enroll').onclick = () =>
  run(async () => {
    const optionsJSON = await request('/api/v1/auth/register/options', {
      token: invitation,
    });
    const response = await startRegistration({ optionsJSON });
    await request('/api/v1/auth/register/verify', response);
    invitation = null;
    document.querySelector('#enroll').hidden = true;
    await showSession();
  });
document.querySelector('#login').onclick = () =>
  run(async () => {
    const optionsJSON = await request('/api/v1/auth/login/options', {});
    const response = await startAuthentication({ optionsJSON });
    await request('/api/v1/auth/login/verify', response);
    await showSession();
  });
document.querySelector('#status').onclick = () =>
  run(async () => {
    const status = await request('/api/v1/gates/mock/status');
    output.textContent = JSON.stringify(status, null, 2);
  });
document.querySelector('#logout').onclick = () =>
  run(async () => {
    await request('/api/v1/auth/logout', {});
    output.textContent = 'Signed out.';
  });
