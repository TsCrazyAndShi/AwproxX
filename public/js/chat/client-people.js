/* People, groups, uploads and moderation calls for the ChatClient. */
import { get, post, patch, del, api } from '../core/api.js';
import { ChatClient } from './client.js';

Object.assign(ChatClient.prototype, {
  async upload(conversationId, blob, name, { kind = 'file', durationMs = 0 } = {}) {
    const q = new URLSearchParams({ conversationId, name, kind, duration: String(durationMs) });
    const { attachment } = await api(`/api/chat/uploads?${q}`, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'application/octet-stream' }, timeout: 120000 });
    return attachment;
  },
  async searchUsers(q) { return (await get(`/api/users/search?q=${encodeURIComponent(q)}`)).users; },
  async openDm(userId) { const { conversation } = await post('/api/chat/dm', { userId }); await this.refresh(); return conversation.id; },
  async createGroup(name, memberIds) { const { conversation } = await post('/api/chat/groups', { name, memberIds }); await this.refresh(); return conversation.id; },
  async rename(id, name) { await patch(`/api/chat/conversations/${id}`, { name }); await this.refresh(); },
  async setPerms(id, perms) { await patch(`/api/chat/conversations/${id}`, { perms }); await this.refresh(); },
  async addMembers(id, userIds) { await post(`/api/chat/conversations/${id}/members`, { userIds }); await this.refresh(); },
  async removeMember(id, userId) { await del(`/api/chat/conversations/${id}/members/${userId}`); await this.refresh(); },
  async setRole(id, userId, role) { await patch(`/api/chat/conversations/${id}/members/${userId}`, { role }); await this.refresh(); },
  async mute(id, muted) { await post(`/api/chat/conversations/${id}/mute`, { muted }); await this.refresh(); },
  block(userId) { return post('/api/chat/blocks', { userId }); },
  report(body) { return post('/api/chat/reports', body); },
});
