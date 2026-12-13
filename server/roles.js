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
/** Who is acting: the signed-in account, or the server admin key (owner level, no account). */
const actorOf = (req) => ({ id: req.user?.id || null, rank: req.adminKey ? RANK.owner : rankOf(req.user?.role), name: req.user?.display_name || (req.adminKey ? 'Server admin key' : '') });

module.exports = { RANK, ROLES, LABELS, rankOf, isStaff, grantable, actorOf };
