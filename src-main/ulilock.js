const crypto = require('crypto');

const MAGIC = Buffer.from('ULILOCK1', 'ascii');
const CURRENT_VERSION = 1;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 32;
const MAX_HEADER_BYTES = 64 * 1024;

/**
 * @param {unknown} input
 * @returns {Buffer}
 */
const toBuffer = (input) => {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  if (ArrayBuffer.isView(input)) {
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new Error('Expected binary buffer');
};

/**
 * @param {Buffer|Uint8Array|ArrayBuffer} input
 * @returns {boolean}
 */
const isUliLockBuffer = (input) => {
  if (!input) return false;
  const buf = toBuffer(input);
  if (buf.length < MAGIC.length + 4) return false;
  return buf.subarray(0, MAGIC.length).equals(MAGIC);
};

/**
 * @param {Buffer|Uint8Array|ArrayBuffer} input
 * @returns {{isUliLock: boolean, version?: number, hint?: string, header?: object, payloadOffset?: number}}
 */
const inspectUliLock = (input) => {
  if (!isUliLockBuffer(input)) {
    return {isUliLock: false};
  }
  const buf = toBuffer(input);
  const headerLen = buf.readUInt32BE(MAGIC.length);
  if (headerLen === 0 || headerLen > MAX_HEADER_BYTES || MAGIC.length + 4 + headerLen > buf.length) {
    const err = new Error('Corrupted UliLock header');
    err.code = 'ULILOCK_CORRUPTED';
    throw err;
  }
  const headerJson = buf.subarray(MAGIC.length + 4, MAGIC.length + 4 + headerLen).toString('utf8');
  let header;
  try {
    header = JSON.parse(headerJson);
  } catch (_e) {
    const err = new Error('Invalid UliLock metadata');
    err.code = 'ULILOCK_CORRUPTED';
    throw err;
  }
  return {
    isUliLock: true,
    version: header.v || CURRENT_VERSION,
    hint: typeof header.hint === 'string' ? header.hint : '',
    header,
    payloadOffset: MAGIC.length + 4 + headerLen
  };
};

/**
 * @param {Buffer|Uint8Array|ArrayBuffer} plainInput
 * @param {string} password
 * @param {string} [hint]
 * @returns {Buffer}
 */
const encryptUliLock = (plainInput, password, hint = '') => {
  if (typeof password !== 'string' || password.length === 0) {
    const err = new Error('Password must not be empty');
    err.code = 'ULILOCK_EMPTY_PASSWORD';
    throw err;
  }

  const plain = toBuffer(plainInput);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P
  });

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();

  const headerObj = {
    v: CURRENT_VERSION,
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    hint: typeof hint === 'string' ? hint.slice(0, 200) : ''
  };
  const headerBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerBuf.length, 0);

  return Buffer.concat([MAGIC, lenBuf, headerBuf, ciphertext]);
};

/**
 * @param {Buffer|Uint8Array|ArrayBuffer} lockedInput
 * @param {string} password
 * @returns {Buffer}
 */
const decryptUliLock = (lockedInput, password) => {
  if (typeof password !== 'string' || password.length === 0) {
    const err = new Error('Incorrect password');
    err.code = 'ULILOCK_BAD_PASSWORD';
    throw err;
  }

  const buf = toBuffer(lockedInput);
  const info = inspectUliLock(buf);
  if (!info.isUliLock || !info.header) {
    const err = new Error('Not a valid UliLock file');
    err.code = 'ULILOCK_INVALID_FORMAT';
    throw err;
  }

  const h = info.header;
  if (h.v !== 1 || h.cipher !== 'aes-256-gcm' || h.kdf !== 'scrypt') {
    const err = new Error('Unsupported UliLock format version');
    err.code = 'ULILOCK_UNSUPPORTED';
    throw err;
  }

  const salt = Buffer.from(h.salt, 'base64');
  const iv = Buffer.from(h.iv, 'base64');
  const tag = Buffer.from(h.tag, 'base64');
  const ciphertext = buf.subarray(info.payloadOffset);

  const key = crypto.scryptSync(password, salt, KEY_LEN, {
    N: Number(h.N) || SCRYPT_N,
    r: Number(h.r) || SCRYPT_R,
    p: Number(h.p) || SCRYPT_P
  });

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (_e) {
    const err = new Error('Incorrect UliLock password or corrupted file');
    err.code = 'ULILOCK_BAD_PASSWORD';
    throw err;
  }
};

module.exports = {
  MAGIC,
  isUliLockBuffer,
  inspectUliLock,
  encryptUliLock,
  decryptUliLock
};
