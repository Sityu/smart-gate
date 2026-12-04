import {
  startRegistration,
  startAuthentication,
} from '@simplewebauthn/browser';
const output = document.querySelector('#result');
const buttons = [...document.querySelectorAll('button')];
const nameField = document.querySelector('#name-field');
const nameInput = document.querySelector('#display-name');
let invitation = new URLSearchParams(location.hash.slice(1)).get('invite');
history.replaceState(null, '', location.pathname);
document.querySelector('#enroll').hidden = !invitation;
if (invitation) {
  nameField.hidden = false;
  document.querySelector('#heading').textContent = 'Set up your access';
  document.querySelector('#intro').textContent =
    'You’re invited. Create a passkey to access your gate.';
  document.querySelector('#login').className = 'button secondary';
  output.textContent = 'Already have a passkey? Use the sign-in button.';
}
function message(text, kind = '') {
  output.textContent = text;
  output.dataset.kind = kind;
}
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
async function run(button, action) {
  buttons.forEach((button) => (button.disabled = true));
  button.setAttribute('aria-busy', 'true');
  try {
    await action();
  } catch (error) {
    const errors = {
      AUTH_FAILED: 'We couldn’t verify your passkey. Please try again.',
      INVITATION_INVALID:
        'This invitation has expired or was already used. Ask for a new invitation, or sign in with your existing passkey.',
      RATE_LIMITED: 'Too many attempts. Please wait a minute and try again.',
      AUTH_UNAVAILABLE:
        'Sign-in is temporarily unavailable. Please try again shortly.',
      AUTH_NOT_CONFIGURED:
        'Sign-in is temporarily unavailable. Please try again shortly.',
      INVALID_NAME: 'Enter a name of up to 80 characters without line breaks.',
    };
    message(
      error.name === 'NotAllowedError'
        ? 'Sign-in was cancelled or your passkey wasn’t available. Please try again.'
        : (errors[error.message] ??
            'Something went wrong. Check your connection and try again.'),
      'error',
    );
  } finally {
    button.setAttribute('aria-busy', 'false');
    buttons.forEach((button) => (button.disabled = false));
  }
}
document.querySelector('#enroll').onclick = (event) =>
  run(event.currentTarget, async () => {
    message('Preparing your invitation…');
    const optionsJSON = await request('/api/v1/auth/register/options', {
      token: invitation,
    });
    message('Follow your device’s prompt to create a passkey.');
    const response = await startRegistration({ optionsJSON });
    message('Saving your passkey…');
    await request('/api/v1/auth/register/verify', {
      ...response,
      name: nameInput.value.trim(),
    });
    invitation = null;
    document.querySelector('#enroll').hidden = true;
    message('You’re ready. Opening gate control…', 'success');
    location.replace('/');
  });
document.querySelector('#login').onclick = (event) =>
  run(event.currentTarget, async () => {
    message('Preparing secure sign-in…');
    const optionsJSON = await request('/api/v1/auth/login/options', {});
    message('Confirm with your passkey on your device.');
    const response = await startAuthentication({ optionsJSON });
    message('Verifying your passkey…');
    await request('/api/v1/auth/login/verify', response);
    const { user } = await request('/api/v1/me');
    if (!user.name) {
      document.querySelector('#heading').textContent = 'Add your name';
      document.querySelector('#intro').textContent =
        'Show your name in gate control instead of your email.';
      nameField.hidden = false;
      document.querySelector('#login').hidden = true;
      document.querySelector('#enroll').hidden = true;
      document.querySelector('#save-name').hidden = false;
      document.querySelector('#skip-name').hidden = false;
      message('You’re signed in. You can also skip this step.');
      nameInput.focus();
      return;
    }
    message('You’re signed in. Opening gate control…', 'success');
    location.replace('/');
  });
document.querySelector('#save-name').onclick = (event) =>
  run(event.currentTarget, async () => {
    message('Saving your name…');
    await request('/api/v1/auth/profile', { name: nameInput.value.trim() });
    location.replace('/');
  });
document.querySelector('#skip-name').onclick = () => location.replace('/');
