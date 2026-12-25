'use strict';
/**
 * Account roles, lowest to highest: user, admin, coowner, owner. "Staff" means admin or above.
 * - admin: moderate (suspend members, handle reports, write the update log).
 * - coowner: everything an admin does, plus give or remove the admin role and edit any update.
 * - owner: everything, plus give or remove the co-owner role.
 * Owners are created on the server with `npm run set-role`, so nobody can claim the role through sign-up.
 * Nobody can change or suspend someone of the same or higher rank, or change their own role.
 */
const RANK = Object.freeze({ user: 0, admin: 1, coowner: 2, owner: 3 });
const ROLES = Object.freeze(Object.keys(RANK));
const LABELS = Object.freeze({ user: 'Member', admin: 'Admin', coowner: 'Co-owner', owner: 'Owner' });

const rankOf = (role) => RANK[role] ?? 0;
const isStaff = (role) => rankOf(role) >= RANK.admin;
/** Roles this rank may hand out: always below their own, never owner. */
const grantable = (actorRank) => ROLES.filter((r) => RANK[r] < actorRank && r !== 'owner');
/** OG tag: accounts made while the app version (package.json) is in 1.0.0 - 1.1.0. A pre-release counts as its version. */
function isOgVersion(version) {
  const [a, b, c] = String(version).split('-')[0].split('.').map(Number);
  const vs = (x, y, z) => a - x || b - y || c - z; // below 0: older than x.y.z, 0: the same, above 0: newer
  return vs(1, 0, 0) >= 0 && vs(1, 1, 0) <= 0;
}
/** Saved on each new account (0/1), so raising the version past 1.1.0 ends OG for newcomers only. */
const OG_NOW = isOgVersion(require('../package.json').version) ? 1 : 0;
/**
 * Who is acting: the signed-in account, a named API key (server/api-keys.js), or the server's own key (owner level, no account).
 * A named key has an id of its own: null would make it the author of everything that has none, such as the starter posts.
 */
const actorOf = (req) => {
  const who = req.user || req.apiKey;
  return { id: who?.id || null, rank: req.adminKey ? RANK.owner : rankOf(who?.role), name: who?.display_name || who?.name || (req.adminKey ? 'Server admin key' : '') };
};

/** Custom name tags (server/user-tags.js): co-owners and owners give them to accounts ranked below them and to themselves. */
const canTag = (actor, user) => actor.rank >= RANK.coowner && !user.is_guest && (user.id === actor.id || rankOf(user.role) < actor.rank);

module.exports = { RANK, ROLES, LABELS, rankOf, isStaff, grantable, actorOf, canTag, isOgVersion, OG_NOW };
