const fs = require('fs');
const fsPromises = require('fs/promises');
const path = require('path');
const {app} = require('electron');
const {writeFileAtomic} = require('./atomic-write-stream');

const STORE_PATH = path.resolve(app.getPath('userData'), 'uli_custom_themes.json');

let cachedJson = undefined;
let pendingWriteCount = 0;
let writeQueue = Promise.resolve();

const loadCustomThemesSync = () => {
  if (cachedJson !== undefined) {
    return cachedJson;
  }
  try {
    cachedJson = fs.readFileSync(STORE_PATH, 'utf-8');
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      console.error('Failed to read custom themes file:', err);
    }
    cachedJson = null;
  }
  return cachedJson;
};

const saveCustomThemes = (jsonString) => {
  if (typeof jsonString !== 'string') {
    return Promise.resolve({ok: false, error: 'Invalid custom theme payload'});
  }
  cachedJson = jsonString;
  pendingWriteCount++;

  const run = async () => {
    try {
      await fsPromises.mkdir(path.dirname(STORE_PATH), {recursive: true});
      await writeFileAtomic(STORE_PATH, jsonString);
      return {ok: true};
    } catch (err) {
      console.error('Failed to save custom themes file:', err);
      return {
        ok: false,
        error: err && err.message ? err.message : String(err)
      };
    } finally {
      pendingWriteCount = Math.max(0, pendingWriteCount - 1);
    }
  };

  const next = writeQueue.then(run, run);
  writeQueue = next.then(() => {}, () => {});
  return next;
};

const hasPendingCustomThemeWrites = () => pendingWriteCount > 0;

const flushCustomThemes = () => writeQueue;

module.exports = {
  STORE_PATH,
  loadCustomThemesSync,
  saveCustomThemes,
  hasPendingCustomThemeWrites,
  flushCustomThemes
};
