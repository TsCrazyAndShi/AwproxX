'use strict';
/** Chat module: private and group messaging, attachments, voice messages, presence and WebRTC call signaling. */
const { createChatService } = require('./service');
const { createUploads } = require('./uploads');
const { createChatRouter } = require('./routes');
const { createChatRealtime } = require('./sockets');

async function register(ctx) {
  const { app, io, config, log, db, auth, audit } = ctx;
  const service = createChatService({ db, config, auth });
  const uploads = createUploads({ db, config, service });
  const realtime = createChatRealtime({ io, config, log, db, auth, service });
  const router = createChatRouter({ config, auth, audit, service, uploads, notify: realtime.notify });

  app.use('/api', router);
  ctx.chat = { service, uploads, realtime };
}

module.exports = { register };
