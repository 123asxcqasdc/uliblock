const {nativeTheme} = require('electron');
const settings = require('./settings');

const DEFAULT_ACCENT = '#22a630';
const MAX_FONT_DATA_URL_LENGTH = 2 * 1024 * 1024;

const hexToRgb = (hex) => {
  if (typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return {r, g, b};
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return {r, g, b};
  }
  return null;
};

const normalizeHex = (hex, fallback = DEFAULT_ACCENT) => {
  const rgb = hexToRgb(hex);
  if (!rgb) return fallback;
  return `#${[rgb.r, rgb.g, rgb.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

const shadeHex = (hex, factor) => {
  const rgb = hexToRgb(hex) || hexToRgb(DEFAULT_ACCENT);
  const adjust = (c) => {
    const next = factor < 0 ? c * (1 + factor) : c + ((255 - c) * factor);
    return Math.max(0, Math.min(255, Math.round(next)));
  };
  return `#${[adjust(rgb.r), adjust(rgb.g), adjust(rgb.b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

const sanitizeCssColor = (value) => {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/[\r\n;{}<>]/g, '').trim();
  if (!trimmed || trimmed.length > 80) return '';
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^(?:rgb|rgba|hsl|hsla)\(\s*[0-9.,%\s/+-]+\s*\)$/i.test(trimmed)) return trimmed;
  return '';
};

const sanitizeBackgroundImage = (value) => {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/[\r\n;{}<>]/g, '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed.length > 400) return '';
  if (/url\s*\(/i.test(trimmed)) return '';
  if (/^(?:linear-gradient|radial-gradient|conic-gradient)\(/i.test(trimmed)) {
    return trimmed;
  }
  return '';
};

const sanitizePayload = (payload) => {
  const p = payload && typeof payload === 'object' ? payload : {};
  const accentColor = normalizeHex(p.accentColor, DEFAULT_ACCENT);
  const menuBarColor = normalizeHex(p.menuBarColor, accentColor);
  const fontFamily = typeof p.fontFamily === 'string'
    ? p.fontFamily.replace(/[\r\n;{}<>]/g, '').trim()
    : '';
  const customFontFaceName = typeof p.customFontFaceName === 'string'
    ? p.customFontFaceName.replace(/[^a-zA-Z0-9_-]/g, '').trim()
    : '';
  const rawFontDataUrl = typeof p.customFontDataUrl === 'string' ? p.customFontDataUrl : '';
  const customFontDataUrl = (
    rawFontDataUrl.startsWith('data:') &&
    rawFontDataUrl.length <= MAX_FONT_DATA_URL_LENGTH
  )
    ? rawFontDataUrl
    : '';
  const uiRoundness = typeof p.uiRoundness === 'number' && !Number.isNaN(p.uiRoundness)
    ? Math.max(0, Math.min(20, Math.round(p.uiRoundness)))
    : null;

  return {
    isDark: typeof p.isDark === 'boolean' ? p.isDark : Boolean(nativeTheme && nativeTheme.shouldUseDarkColors),
    accentColor,
    menuBarColor,
    fontFamily,
    customFontFaceName,
    customFontDataUrl,
    uiRoundness,
    bgColor: sanitizeCssColor(p.bgColor),
    surfaceColor: sanitizeCssColor(p.surfaceColor),
    surfaceHoverColor: sanitizeCssColor(p.surfaceHoverColor),
    textColor: sanitizeCssColor(p.textColor),
    linkColor: sanitizeCssColor(p.linkColor),
    borderColor: sanitizeCssColor(p.borderColor),
    inputBgColor: sanitizeCssColor(p.inputBgColor),
    menuBarBackgroundImage: sanitizeBackgroundImage(p.menuBarBackgroundImage)
  };
};

let currentUiTheme = settings.uiTheme ? sanitizePayload(settings.uiTheme) : null;
const listeners = new Set();

const resolveTheme = (raw) => {
  const base = raw
    ? sanitizePayload(raw)
    : sanitizePayload({
      isDark: Boolean(nativeTheme && nativeTheme.shouldUseDarkColors),
      accentColor: DEFAULT_ACCENT,
      menuBarColor: DEFAULT_ACCENT
    });

  const rgb = hexToRgb(base.accentColor) || {r: 34, g: 166, b: 48};
  const softAlpha = base.isDark ? 0.22 : 0.14;
  const selectedAlpha = base.isDark ? 0.24 : 0.14;

  return {
    isDark: base.isDark,
    accentColor: base.accentColor,
    accentHover: shadeHex(base.accentColor, -0.18),
    accentSoft: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${softAlpha})`,
    accentSelected: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${selectedAlpha})`,
    menuBarColor: base.menuBarColor,
    menuBarDark: shadeHex(base.menuBarColor, -0.26),
    fontFamily: base.fontFamily,
    customFontFaceName: base.customFontFaceName,
    customFontDataUrl: base.customFontDataUrl,
    uiRoundness: base.uiRoundness,
    bgColor: base.bgColor,
    surfaceColor: base.surfaceColor,
    surfaceHoverColor: base.surfaceHoverColor,
    textColor: base.textColor,
    linkColor: base.linkColor,
    borderColor: base.borderColor,
    inputBgColor: base.inputBgColor,
    menuBarBackgroundImage: base.menuBarBackgroundImage
  };
};

const emitChange = () => {
  const resolved = getResolvedWindowTheme();
  for (const listener of listeners) {
    try {
      listener(resolved);
    } catch (_e) {
      // ignore
    }
  }
};

const getResolvedWindowTheme = () => resolveTheme(currentUiTheme);

const setUiTheme = (payload) => {
  const next = sanitizePayload(payload);
  const prevSerialized = currentUiTheme ? JSON.stringify(currentUiTheme) : '';
  const nextSerialized = JSON.stringify(next);
  currentUiTheme = next;

  if (prevSerialized !== nextSerialized) {
    // Keep tw_config.json compact even if a huge font file was uploaded
    const persisted = Object.assign({}, next);
    if (persisted.customFontDataUrl && persisted.customFontDataUrl.length > 262144) {
      persisted.customFontDataUrl = '';
      persisted.customFontFaceName = '';
      if (!persisted.fontFamily || persisted.fontFamily.includes('UliThemeFont_')) {
        persisted.fontFamily = '';
      }
    }
    settings.uiTheme = persisted;
    settings.save().catch(() => {});
    emitChange();
  }
  return getResolvedWindowTheme();
};

const onWindowThemeChanged = (listener) => {
  if (typeof listener !== 'function') {
    return () => {};
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

if (nativeTheme && typeof nativeTheme.on === 'function') {
  nativeTheme.on('updated', () => {
    if (!currentUiTheme) {
      emitChange();
    }
  });
}

module.exports = {
  getResolvedWindowTheme,
  setUiTheme,
  onWindowThemeChanged
};
