'use strict';
/** Only plain values reach a database server. The drivers would write out an object or a list as SQL or JSON of its own. */
module.exports = function plain(params = []) {
  for (const v of params) {
    if (v !== null && !['string', 'number', 'bigint'].includes(typeof v) && !Buffer.isBuffer(v)) throw new TypeError(`A database value must be text, a number or null, not ${Array.isArray(v) ? 'a list' : typeof v}.`);
  }
  return params;
};
