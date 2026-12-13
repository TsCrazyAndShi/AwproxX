/* Client-side account state. The server owns all secrets: passwords are hashed there, sessions are HttpOnly cookies. */
import { Emitter } from './emitter.js';
import { api, get, post, put, patch, del } from './api.js';
import { prefs } from './prefs.js';

class Auth extends Emitter {
  constructor() {
    super();
    this.user = null;
    this.features = { signups: true, guests: true, mail: false, minPasswordLength: 10 };
    this.ready = false;
    this.offline = false;
    this.error = '';
    this._refreshing = null;
  }

  get signedIn() { return Boolean(this.user); }
  get isAccount() { return Boolean(this.user && !this.user.isGuest); }

  /** Load the current session. Never throws: when the server is unreachable we say so instead. */
  refresh() {
    if (this._refreshing) return this._refreshing;
    this._refreshing = (async () => {
      try {
        const r = await get('/api/auth/me', { timeout: 8000 });
        this.user = r.user;
        this.features = { ...this.features, ...r.features };
        this.offline = false;
        this.error = '';
        if (this.user) this._syncPrefs(); else prefs.detachRemote();
      } catch (err) {
        this.user = null;
        this.offline = true;
        this.error = err.message;
      } finally {
        this.ready = true;
        this._refreshing = null;
        this.emit('change');
      }
      return this.user;
    })();
    return this._refreshing;
  }

  async _syncPrefs() {
    if (!prefs.get('account.syncSettings')) return;
    try {
      const r = await get('/api/me/settings');
      prefs.attachRemote({ save: (values, updatedAt) => put('/api/me/settings', { settings: values, updatedAt }) });
      if (r.updatedAt) prefs.applyRemote(r.settings, r.updatedAt);
      else prefs._scheduleRemote();
    } catch { /* settings sync is optional */ }
  }

  async _apply(res) {
    this.user = res.user;
    this.offline = false;
    this.emit('change');
    this._syncPrefs();
    return res.user;
  }

  signup(body) { return post('/api/auth/signup', body).then((r) => this._apply(r)); }
  login(body) { return post('/api/auth/login', body).then((r) => this._apply(r)); }
  guest() { return post('/api/auth/guest', {}).then((r) => this._apply(r)); }

  async logout() {
    try { await post('/api/auth/logout', {}); } finally {
      this.user = null;
      prefs.detachRemote();
      this.emit('change');
      this.emit('logout');
    }
  }

  forgot(email) { return post('/api/auth/password/forgot', { email }); }
  reset(token, password) { return post('/api/auth/password/reset', { token, password }); }
  changePassword(current, next) { return post('/api/auth/password/change', { current, next }); }

  async updateProfile(body) {
    const r = await patch('/api/me/profile', body);
    this.user = r.user;
    this.emit('change');
    return r.user;
  }

  async uploadAvatar(file) {
    const r = await api('/api/me/avatar', { method: 'POST', body: file, headers: { 'Content-Type': file.type }, timeout: 30000 });
    this.user = r.user;
    this.emit('change');
    return r.user;
  }

  async removeAvatar() {
    const r = await del('/api/me/avatar');
    this.user = r.user;
    this.emit('change');
  }

  sessions() { return get('/api/auth/sessions'); }
  revokeOthers() { return post('/api/auth/sessions/revoke-others', {}); }
}

export const auth = new Auth();
