import type { Actions } from '@sveltejs/kit';
import { fail, redirect } from '@sveltejs/kit';
import {
  verifyPassword,
  createSession,
  loginBlocked,
  recordLoginFailure,
  clearLoginFailures
} from '$lib/sessions.js';

export const actions: Actions = {
  default: async ({ request, cookies, url, getClientAddress }) => {
    const address = getClientAddress();
    if (loginBlocked(address)) {
      return fail(429, { error: 'Too many failed attempts. Try again in 15 minutes.' });
    }

    const data     = await request.formData();
    const username = data.get('username') as string;
    const password = data.get('password') as string;

    if (!verifyPassword(username, password)) {
      recordLoginFailure(address);
      return fail(401, { error: 'Invalid username or password' });
    }
    clearLoginFailures(address);

    const token = createSession();
    cookies.set('session', token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: url.protocol === 'https:',
      maxAge: 60 * 60 * 24
    });

    throw redirect(303, '/');
  }
};
