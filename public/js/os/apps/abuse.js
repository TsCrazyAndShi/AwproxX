/* Admin Abuse: a shortcut straight to the effects board. */
import { mount as mountStaff } from './staff.js';

export const mount = (body, ctx) => mountStaff(body, { ...ctx, args: { view: 'abuse', ...(ctx.args || {}) } });
