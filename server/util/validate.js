'use strict';
/** Small input validation helpers. They return cleaned values or throw HttpError. */

class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g;

function cleanText(value, { max = 200, min = 0, multiline = false, field = 'value' } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_input', `${field} must be text`);
  let v = value.normalize('NFC').replace(CONTROL, '');
  if (!multiline) v = v.replace(/[\r\n\t]+/g, ' ');
  v = v.trim();
  if (v.length < min) throw new HttpError(400, 'invalid_input', `${field} must be at least ${min} characters`);
  if (v.length > max) throw new HttpError(400, 'invalid_input', `${field} must be at most ${max} characters`);
  return v;
}

const USERNAME = /^[a-z0-9][a-z0-9_.-]{2,23}$/i;
function username(value) {
  const v = cleanText(value, { max: 24, min: 3, field: 'username' });
  if (!USERNAME.test(v)) throw new HttpError(400, 'invalid_username', 'Usernames are 3-24 characters: letters, numbers, dot, dash or underscore.');
  return v;
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
function email(value, { required = false } = {}) {
  const v = cleanText(value ?? '', { max: 254, field: 'email' });
  if (!v) {
    if (required) throw new HttpError(400, 'invalid_email', 'Enter an email address.');
    return '';
  }
  if (!EMAIL.test(v)) throw new HttpError(400, 'invalid_email', 'That email address does not look right.');
  return v;
}

const COMMON = new Set(['password', 'password1', 'password12', 'password123', 'password1234', 'password12345', 'passw0rd123', 'p@ssw0rd123', '1234567890', '123456789', '0123456789', '1234512345', '1q2w3e4r5t', '1qaz2wsx3edc', 'qwertyuiop', 'qwerty12345', 'qwerty123456', 'qwertyuiop123', 'iloveyou12', 'iloveyou123', 'letmein123', 'letmein1234', 'welcome123', 'welcome1234', 'admin12345', 'adminadmin', 'administrator', 'changeme123', 'abc1234567', 'abcdefghij', 'football123', 'baseball123', 'superman123', 'trustno1234', 'monkey12345', 'dragon12345', 'master12345', 'minecraft123', 'fortnite123', 'awproxawprox', 'awprox1234', 'awprox12345']);
function password(value, { min = 10, userHints = [] } = {}) {
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_password', 'Enter a password.');
  if (value.length < min) throw new HttpError(400, 'weak_password', `Use at least ${min} characters.`);
  if (value.length > 200) throw new HttpError(400, 'invalid_password', 'That password is too long (200 characters maximum).');
  const lower = value.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(value)) throw new HttpError(400, 'weak_password', 'That password is too easy to guess.');
  for (const hint of userHints) {
    if (hint && hint.length >= 3 && lower.includes(hint.toLowerCase())) throw new HttpError(400, 'weak_password', 'Do not use your name or email in your password.');
  }
  return value;
}

function oneOf(value, allowed, field = 'value') {
  if (!allowed.includes(value)) throw new HttpError(400, 'invalid_input', `${field} is not valid`);
  return value;
}

function int(value, { min = -Infinity, max = Infinity, field = 'value', def } = {}) {
  if ((value === undefined || value === null || value === '') && def !== undefined) return def;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, 'invalid_input', `${field} must be a whole number between ${min} and ${max}`);
  return n;
}

function id(value, field = 'id') {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(value)) throw new HttpError(400, 'invalid_input', `${field} is not valid`);
  return value;
}

module.exports = { HttpError, cleanText, username, email, password, oneOf, int, id };
