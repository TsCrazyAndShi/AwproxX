/* The staff console menu. Each role gets its own panel name, colour and set of sections. */
export const PANELS = {
  owner: { title: 'Owner Panel', tag: 'Owner', blurb: 'Full control of this server.', colors: ['#fbbf24', '#b45309'] },
  coowner: { title: 'Co-owner Panel', tag: 'Co-owner', blurb: 'Run the team and keep things moving.', colors: ['#c084fc', '#6b21a8'] },
  admin: { title: 'Admin Panel', tag: 'Admin', blurb: 'Moderate, post and cause chaos.', colors: ['#63e5cf', '#0f766e'] },
};

const ITEM = {
  overview: { id: 'overview', label: 'Overview', icon: 'home' },
  users: { id: 'users', label: 'Users', icon: 'users' },
  reports: { id: 'reports', label: 'Reports', icon: 'flag' },
  updates: { id: 'updates', label: 'Updates', icon: 'bell' },
  messages: { id: 'messages', label: 'Home messages', icon: 'message' },
  abuse: { id: 'abuse', label: 'Admin abuse', icon: 'zap' },
  broadcast: { id: 'broadcast', label: 'Broadcast', icon: 'send' },
  activity: { id: 'audit', label: 'My activity', icon: 'list' },
  audit: { id: 'audit', label: 'Audit log', icon: 'list' },
  staff: { id: 'staff', label: 'Staff and roles', icon: 'shield-check' },
  site: { id: 'site', label: 'Site controls', icon: 'sliders' },
  tags: { id: 'tags', label: 'User tags', icon: 'tag' },
  keys: { id: 'keys', label: 'API keys', icon: 'key' },
  server: { id: 'server', label: 'Server', icon: 'server' },
  apps: { id: 'apps', label: 'Admin apps', icon: 'grid' },
};

/** Sections for a role: admins moderate, post and run events; co-owners add the team; the owner adds the site and server. */
export function menuFor(role) {
  const groups = [
    { label: '', items: [ITEM.overview] },
    { label: 'Moderation', items: [ITEM.users, ITEM.reports] },
    { label: 'Content', items: [ITEM.updates, ITEM.messages] },
    { label: 'Fun', items: [ITEM.abuse, ITEM.broadcast] },
  ];
  if (role === 'admin') groups.push({ label: 'You', items: [ITEM.activity] });
  if (role === 'coowner' || role === 'owner') groups.push({ label: 'Team', items: [ITEM.staff, ITEM.audit] });
  if (role === 'owner') groups.push({ label: 'System', items: [ITEM.site, ITEM.tags, ITEM.keys, ITEM.server] }, { label: 'Owner', items: [ITEM.apps] });
  return groups;
}

/** The owner can open the panels of lower ranks, and a co-owner can open the Admin Panel. */
export function canViewAs(myRole, panel) {
  if (myRole === 'owner') return panel === 'admin' || panel === 'coowner';
  if (myRole === 'coowner') return panel === 'admin';
  return false;
}
