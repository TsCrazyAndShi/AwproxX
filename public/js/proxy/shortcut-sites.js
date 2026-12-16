/* The built-in site shortcuts: shown on the browser's new tab page and the AWprox OS desktop until someone edits the
 * list (public/js/proxy/shortcuts.js). Their icons ship with AWprox in /img/sites/<id>.webp, made once by
 * scripts/build-site-icons.js, so they show at once and the browser never contacts a site for its icon.
 * Data only (no imports): the build script reads it too. */
export const DEFAULT_SHORTCUTS = [
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/' },
  { id: 'discord', name: 'Discord', url: 'https://discord.com/app' },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com/' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com/' },
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/' },
  { id: 'twitch', name: 'Twitch', url: 'https://www.twitch.tv/' },
  { id: 'x', name: 'X', url: 'https://x.com/' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/' },
  { id: 'wikipedia', name: 'Wikipedia', url: 'https://www.wikipedia.org/' },
  { id: 'github', name: 'GitHub', url: 'https://github.com/' },
];

/** Free movie and TV sites (with ads), shown in the Movies app. Their icons are made the same way (icon: another site's). */
export const MOVIE_SITES = [
  { id: 'tubi', name: 'Tubi', url: 'https://tubitv.com/', about: 'Free films and shows' },
  { id: 'pluto', name: 'Pluto TV', url: 'https://pluto.tv/', about: 'Free live channels and films' },
  { id: 'plex', name: 'Plex', url: 'https://watch.plex.tv/', about: 'Free films and live TV' },
  { id: 'youtube-movies', icon: 'youtube', name: 'YouTube Movies', url: 'https://www.youtube.com/feed/storefront', about: 'Some films free with ads' },
];

export const shippedIconUrl = (id) => `/img/sites/${id}.webp`;
