import type { Actions, PageServerLoad } from './$types';
import {
  getClients,
  getConfig,
  runForge,
  CLIENT_NAME_RE,
  SIZE_RE,
  DURATION_RE
} from '$lib/wgforge.js';
import { fail, redirect } from '@sveltejs/kit';

const SINGLE_ACTIONS = ['enable', 'disable', 'remove', 'regenerate', 'extend', 'setexpiry'];
const BULK_ACTIONS = ['enable', 'disable', 'remove'];

export const load: PageServerLoad = () => {
  const clients  = getClients();
  const config   = getConfig();
  return { clients, endpoint: config['VPS_ENDPOINT'] ?? '' };
};

export const actions: Actions = {
  add: async ({ request }) => {
    const data   = await request.formData();
    const name   = (data.get('name') as string)?.trim();
    const limit  = (data.get('limit') as string)?.trim();
    const expiry = (data.get('expiry') as string)?.trim();

    if (!name) return fail(400, { error: 'Name is required' });
    if (!CLIENT_NAME_RE.test(name)) {
      return fail(400, { error: 'Name may only contain letters, digits, ".", "-" and "_"' });
    }
    if (limit && !SIZE_RE.test(limit)) {
      return fail(400, { error: 'Invalid limit. Use a size such as 500MB, 10GB or 1TB' });
    }
    if (expiry && expiry !== 'never' && !DURATION_RE.test(expiry)) {
      return fail(400, { error: 'Invalid expiry. Use a duration such as 90m, 12h, 30d or 2w' });
    }

    // expiry is positional after limit in the CLI, so fill the limit slot with
    // 0 (= no limit) when an expiry is given without a limit.
    const args = ['add', name];
    if (limit || expiry) args.push(limit || '0');
    if (expiry) args.push(expiry);

    try {
      runForge(args);
    } catch (e) {
      return fail(500, { error: (e as Error).message });
    }
    throw redirect(303, '/');
  },

  action: async ({ request }) => {
    const data   = await request.formData();
    const name   = (data.get('name') as string)?.trim();
    const act    = (data.get('action') as string)?.trim();
    const amount = (data.get('amount') as string)?.trim();

    if (!name || !CLIENT_NAME_RE.test(name)) return fail(400, { error: 'Invalid client name' });
    if (!SINGLE_ACTIONS.includes(act)) return fail(400, { error: 'Unknown action' });

    const needsAmount = act === 'extend' || act === 'setexpiry';
    if (needsAmount) {
      if (!amount) return fail(400, { error: 'Amount is required' });
      if (act === 'extend' && !SIZE_RE.test(amount)) {
        return fail(400, { error: 'Invalid amount. Use a size such as 500MB, 10GB or 1TB' });
      }
      if (act === 'setexpiry' && amount !== 'never' && !DURATION_RE.test(amount)) {
        return fail(400, { error: 'Invalid expiry. Use a duration such as 90m, 12h, 30d, 2w or never' });
      }
    }

    try {
      runForge(needsAmount ? [act, name, amount] : [act, name]);
    } catch (e) {
      return fail(500, { error: (e as Error).message });
    }
    throw redirect(303, '/');
  },

  bulk: async ({ request }) => {
    const data  = await request.formData();
    const act   = (data.get('action') as string)?.trim();
    const names = (data.getAll('name') as string[]).map((n) => n.trim());

    if (!names.length) return fail(400, { error: 'No clients selected' });
    if (!BULK_ACTIONS.includes(act)) return fail(400, { error: 'Unknown action' });
    if (!names.every((n) => CLIENT_NAME_RE.test(n))) {
      return fail(400, { error: 'Invalid client name' });
    }

    try {
      for (const name of names) runForge([act, name]);
    } catch (e) {
      return fail(500, { error: (e as Error).message });
    }
    throw redirect(303, '/');
  }
};
