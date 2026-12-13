'use strict';
/** Outgoing mail. Uses SMTP when SMTP_URL is set; otherwise falls back to the server log and says so honestly. */

function createMailer(config, log) {
  let transport = null;
  let failed = false;

  function smtp() {
    if (transport || failed || !config.mail.smtpUrl) return transport;
    try {
      transport = require('nodemailer').createTransport(config.mail.smtpUrl);
    } catch (err) {
      failed = true;
      log.error('[mail] could not start SMTP transport:', err.message);
    }
    return transport;
  }

  return {
    get configured() {
      return Boolean(config.mail.smtpUrl) && !failed;
    },

    /** Resolves { delivered: boolean, channel: 'smtp' | 'console' }. Never throws for delivery problems. */
    async send({ to, subject, text }) {
      const t = smtp();
      if (t) {
        try {
          await t.sendMail({ from: config.mail.from, to, subject, text });
          return { delivered: true, channel: 'smtp' };
        } catch (err) {
          log.error('[mail] send failed:', err.message);
          return { delivered: false, channel: 'smtp', error: err.message };
        }
      }
      log.info(`[mail:not-sent] SMTP is not configured. Message for ${to}\n--- ${subject}\n${text}\n---`);
      return { delivered: false, channel: 'console' };
    },
  };
}

module.exports = { createMailer };
