import lottie from 'lottie-web';
import AddonHooks from '../../addons/hooks';

const STORAGE_KEY = 'uliblock:custom-themes:v1';
const STYLE_BASE_ID = 'uliblock-custom-theme-style';
const STYLE_CSS_ID = 'uliblock-custom-theme-css';
const LOTTIE_CONTAINER_ID = 'uliblock-lottie-wallpaper';

const ICON_SELECTORS = {
    greenFlag: 'img[data-uli-icon="green-flag"]',
    stopAll: 'img[data-uli-icon="stop-all"]',
    fullscreen: 'img[data-uli-icon="fullscreen"]',
    settings: 'img[data-uli-icon="settings"]',
    logo: '#logo_img'
};

let domObserver = null;
let currentAppliedIcons = null;
let currentLottieConfig = null;
let lottieInstance = null;
let lottieMountedContainer = null;
let lottieMountedSignature = '';
let lastAppliedBlockFontSig = '';

const THEME_FONT_PRESETS = {
    bundled: [
        {value: 'Sans Serif', labelRu: 'Sans Serif (Noto Sans)', labelEn: 'Sans Serif (Noto Sans)'},
        {value: 'Serif', labelRu: 'Serif (Source Serif Pro)', labelEn: 'Serif (Source Serif Pro)'},
        {value: 'Archivo', labelRu: 'Archivo', labelEn: 'Archivo'},
        {value: 'Archivo Black', labelRu: 'Archivo Black (жирный)', labelEn: 'Archivo Black'},
        {value: 'Pixel', labelRu: 'Pixel (пиксельный)', labelEn: 'Pixel'},
        {value: 'Arcade', labelRu: 'Arcade (8-bit)', labelEn: 'Arcade (8-bit)'},
        {value: 'Technological', labelRu: 'Technological (моноширинный)', labelEn: 'Technological'},
        {value: 'Scratch', labelRu: 'Scratch', labelEn: 'Scratch'},
        {value: 'Handwriting', labelRu: 'Handwriting (рукописный)', labelEn: 'Handwriting'},
        {value: 'Marker', labelRu: 'Marker (маркер)', labelEn: 'Marker'},
        {value: 'Curly', labelRu: 'Curly (фигурный)', labelEn: 'Curly'},
        {value: 'Bubbly', labelRu: 'Bubbly (округлый)', labelEn: 'Bubbly'},
        {value: 'Playful', labelRu: 'Playful (комикс)', labelEn: 'Playful'},
        {value: 'Bits and Bytes', labelRu: 'Bits and Bytes', labelEn: 'Bits and Bytes'}
    ],
    system: [
        {
            value: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
            labelRu: 'Системный (Segoe UI / Roboto / SF)',
            labelEn: 'System UI (Segoe UI / Roboto / SF)'
        },
        {value: 'Georgia, serif', labelRu: 'Georgia (с засечками)', labelEn: 'Georgia (Serif)'},
        {value: '"Trebuchet MS", sans-serif', labelRu: 'Trebuchet MS', labelEn: 'Trebuchet MS'},
        {value: 'Verdana, sans-serif', labelRu: 'Verdana', labelEn: 'Verdana'},
        {value: '"Comic Sans MS", "Comic Sans", cursive', labelRu: 'Comic Sans MS', labelEn: 'Comic Sans MS'},
        {
            value: 'ui-monospace, "Cascadia Code", "JetBrains Mono", Consolas, monospace',
            labelRu: 'Monospace (код)',
            labelEn: 'Monospace'
        }
    ]
};

const GENERIC_FONT_KEYWORDS = new Set([
    'serif',
    'sans-serif',
    'monospace',
    'cursive',
    'fantasy',
    'system-ui',
    'ui-serif',
    'ui-sans-serif',
    'ui-monospace',
    'ui-rounded'
]);

const sanitizeFontFamilyString = value => {
    if (typeof value !== 'string') return '';
    return value.replace(/[\r\n;{}<>]/g, '').trim();
};

const resolveThemeFont = theme => {
    if (!theme || typeof theme !== 'object') {
        return {fontFaceName: '', cssFontFamily: '', customFontDataUrl: ''};
    }
    if (typeof theme.customFontDataUrl === 'string' && theme.customFontDataUrl.startsWith('data:')) {
        const safeId = (theme.id || 'custom').replace(/[^a-zA-Z0-9_-]/g, '');
        const fontFaceName = `UliThemeFont_${safeId || 'custom'}`;
        return {
            fontFaceName,
            cssFontFamily: `"${fontFaceName}", sans-serif`,
            customFontDataUrl: theme.customFontDataUrl
        };
    }
    const clean = sanitizeFontFamilyString(theme.fontFamily);
    if (!clean) {
        return {fontFaceName: '', cssFontFamily: '', customFontDataUrl: ''};
    }
    if (clean.includes(',') || clean.includes('"') || clean.includes('\'')) {
        return {
            fontFaceName: '',
            cssFontFamily: clean,
            customFontDataUrl: ''
        };
    }
    if (GENERIC_FONT_KEYWORDS.has(clean.toLowerCase())) {
        return {
            fontFaceName: '',
            cssFontFamily: clean,
            customFontDataUrl: ''
        };
    }
    return {
        fontFaceName: '',
        cssFontFamily: `"${clean}", sans-serif`,
        customFontDataUrl: ''
    };
};

const refreshBlocklyFontMetrics = nextSig => {
    if (nextSig === lastAppliedBlockFontSig) return;
    lastAppliedBlockFontSig = nextSig;

    const ScratchBlocks = AddonHooks.blockly;
    const workspace = AddonHooks.blocklyWorkspace ||
        (ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' ?
            ScratchBlocks.getMainWorkspace() :
            null);
    if (!ScratchBlocks || !workspace) return;

    try {
        if (ScratchBlocks.Field) {
            ScratchBlocks.Field.cacheWidths_ = {};
            ScratchBlocks.Field.measureFonts_ = Object.create(null);
        }
        if (typeof workspace.getAllBlocks === 'function') {
            const blocks = workspace.getAllBlocks(false);
            for (let i = 0; i < blocks.length; i++) {
                if (typeof blocks[i].render === 'function') {
                    blocks[i].render(false);
                }
            }
        }
        const flyout = typeof workspace.getFlyout === 'function' ? workspace.getFlyout() : null;
        const flyoutWs = flyout && typeof flyout.getWorkspace === 'function' ? flyout.getWorkspace() : null;
        if (flyoutWs && typeof flyoutWs.getAllBlocks === 'function') {
            const flyoutBlocks = flyoutWs.getAllBlocks(false);
            for (let i = 0; i < flyoutBlocks.length; i++) {
                if (typeof flyoutBlocks[i].render === 'function') {
                    flyoutBlocks[i].render(false);
                }
            }
        }
        if (typeof ScratchBlocks.svgResize === 'function') {
            ScratchBlocks.svgResize(workspace);
        }
    } catch (_e) {
        // ignore Blockly re-render issues when modal is open without workspace
    }
};

const isValidLottieData = data => Boolean(
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    Array.isArray(data.layers) &&
    data.layers.length > 0 &&
    (typeof data.fr === 'number' || typeof data.op === 'number' || typeof data.v === 'string')
);

/**
 * Converts #rrggbb hex to {r, g, b}.
 * @param {string} hex
 * @returns {{r: number, g: number, b: number} | null}
 */
const hexToRgb = hex => {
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

/**
 * Darkens or lightens an RGB color by factor (-1..1).
 * @param {{r: number, g: number, b: number}} rgb
 * @param {number} factor
 * @returns {string}
 */
const shadeHex = (rgb, factor) => {
    const adjust = c => {
        const next = factor < 0 ? c * (1 + factor) : c + ((255 - c) * factor);
        return Math.max(0, Math.min(255, Math.round(next)));
    };
    const r = adjust(rgb.r);
    const g = adjust(rgb.g);
    const b = adjust(rgb.b);
    return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
};

const createEmptyTheme = (name = 'New Theme') => ({
    id: `uli-theme-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    darkMode: false,
    accentColor: '#22a630',
    useCustomAccent: true,
    menuBarColor: '',
    wallpaperDataUrl: '',
    wallpaperLottieData: null,
    wallpaperLottieName: '',
    wallpaperLottieSpeed: 1,
    wallpaperOpacity: 0.35,
    wallpaperBlur: 0,
    wallpaperSize: 'cover',
    uiRoundness: '',
    fontFamily: '',
    customFontDataUrl: '',
    customFontName: '',
    applyFontToBlocks: true,
    icons: {
        greenFlag: '',
        stopAll: '',
        fullscreen: '',
        settings: '',
        logo: ''
    },
    customCss: ''
});

const sanitizeTheme = raw => {
    const r = raw && typeof raw === 'object' ? raw : {};
    const base = createEmptyTheme(typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'My Theme');
    if (typeof r.id === 'string' && r.id.trim()) {
        base.id = r.id.trim();
    }
    if (typeof r.darkMode === 'boolean') {
        base.darkMode = r.darkMode;
    } else if (typeof r.isDark === 'boolean') {
        base.darkMode = r.isDark;
    } else if (r.gui === 'dark') {
        base.darkMode = true;
    }
    if (typeof r.accentColor === 'string' && hexToRgb(r.accentColor)) {
        base.accentColor = r.accentColor;
    }
    if (typeof r.useCustomAccent === 'boolean') {
        base.useCustomAccent = r.useCustomAccent;
    }
    if (typeof r.menuBarColor === 'string' && (!r.menuBarColor || hexToRgb(r.menuBarColor))) {
        base.menuBarColor = r.menuBarColor;
    }
    if (typeof r.wallpaperDataUrl === 'string') {
        base.wallpaperDataUrl = r.wallpaperDataUrl;
    }
    if (isValidLottieData(r.wallpaperLottieData)) {
        base.wallpaperLottieData = r.wallpaperLottieData;
    }
    if (typeof r.wallpaperLottieName === 'string') {
        base.wallpaperLottieName = r.wallpaperLottieName;
    }
    if (typeof r.wallpaperLottieSpeed === 'number' && !Number.isNaN(r.wallpaperLottieSpeed)) {
        base.wallpaperLottieSpeed = Math.max(0.25, Math.min(2.5, r.wallpaperLottieSpeed));
    }
    if (typeof r.wallpaperOpacity === 'number' && !Number.isNaN(r.wallpaperOpacity)) {
        base.wallpaperOpacity = Math.max(0.05, Math.min(1, r.wallpaperOpacity));
    }
    if (typeof r.wallpaperBlur === 'number' && !Number.isNaN(r.wallpaperBlur)) {
        base.wallpaperBlur = Math.max(0, Math.min(24, r.wallpaperBlur));
    }
    if (['cover', 'contain', 'repeat'].includes(r.wallpaperSize)) {
        base.wallpaperSize = r.wallpaperSize;
    }
    if (r.uiRoundness === '' || (typeof r.uiRoundness === 'number' && r.uiRoundness >= 0 && r.uiRoundness <= 20)) {
        base.uiRoundness = r.uiRoundness;
    }
    if (typeof r.fontFamily === 'string') {
        base.fontFamily = sanitizeFontFamilyString(r.fontFamily);
    }
    if (typeof r.customFontDataUrl === 'string' && r.customFontDataUrl.startsWith('data:')) {
        base.customFontDataUrl = r.customFontDataUrl;
    }
    if (typeof r.customFontName === 'string') {
        base.customFontName = r.customFontName.trim();
    }
    if (typeof r.applyFontToBlocks === 'boolean') {
        base.applyFontToBlocks = r.applyFontToBlocks;
    }
    if (r.icons && typeof r.icons === 'object') {
        for (const key of Object.keys(base.icons)) {
            if (typeof r.icons[key] === 'string') {
                base.icons[key] = r.icons[key];
            }
        }
    }
    if (typeof r.customCss === 'string') {
        base.customCss = r.customCss;
    }
    return base;
};

const IDB_NAME = 'uliblock-custom-themes';
const IDB_STORE = 'stores';
const IDB_KEY = 'v1';

let memoryStoreCache = null;
let idbHydrationStarted = false;
let lastPersistPromise = Promise.resolve({ok: true});

const hasDiskBridge = () => (
    typeof window !== 'undefined' &&
    Boolean(window.EditorPreload) &&
    Boolean(window.EditorPreload.customThemes) &&
    typeof window.EditorPreload.customThemes.loadSync === 'function' &&
    typeof window.EditorPreload.customThemes.save === 'function'
);

const parseRawStore = raw => {
    if (!raw || typeof raw !== 'string') {
        return {themes: [], activeThemeId: null};
    }
    try {
        const parsed = JSON.parse(raw);
        const themes = Array.isArray(parsed && parsed.themes) ? parsed.themes.map(sanitizeTheme) : [];
        const activeThemeId = parsed &&
            typeof parsed.activeThemeId === 'string' &&
            themes.some(t => t.id === parsed.activeThemeId) ?
            parsed.activeThemeId :
            null;
        return {themes, activeThemeId};
    } catch (_e) {
        return {themes: [], activeThemeId: null};
    }
};

const readLegacyLocalStorage = () => {
    try {
        if (typeof localStorage === 'undefined') return null;
        return localStorage.getItem(STORAGE_KEY);
    } catch (_e) {
        return null;
    }
};

const clearLegacyLocalStorage = () => {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(STORAGE_KEY);
        }
    } catch (_e) {
        // ignore
    }
};

const openThemeIdb = () => new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
        }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
});

const readStoreFromIdb = async () => {
    const db = await openThemeIdb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(IDB_KEY);
        req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => reject(req.error || new Error('Failed to read IndexedDB'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
    });
};

const writeStoreToIdb = async serialized => {
    const db = await openThemeIdb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(serialized, IDB_KEY);
        tx.oncomplete = () => {
            db.close();
            resolve({ok: true});
        };
        tx.onerror = () => {
            const err = tx.error || new Error('Failed to write IndexedDB');
            db.close();
            reject(err);
        };
    });
};

const dispatchStoreChanged = payload => {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
            window.dispatchEvent(new CustomEvent('uliblock:custom-theme-changed', {detail: payload}));
        } catch (_e) {
            // ignore
        }
    }
};

const persistSerializedStore = serialized => {
    if (hasDiskBridge()) {
        const p = Promise.resolve(window.EditorPreload.customThemes.save(serialized)).then(res => {
            if (res && res.ok === false) {
                throw new Error(res.error || 'Disk write failed');
            }
            clearLegacyLocalStorage();
            return {ok: true};
        });
        lastPersistPromise = p;
        return p;
    }
    const p = writeStoreToIdb(serialized).then(() => {
        clearLegacyLocalStorage();
        return {ok: true};
    }).catch(idbErr => {
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(STORAGE_KEY, serialized);
                return {ok: true};
            }
        } catch (_lsErr) {
            // fall through to throw idbErr
        }
        throw idbErr;
    });
    lastPersistPromise = p;
    return p;
};

const startIdbHydration = () => {
    if (idbHydrationStarted || hasDiskBridge() || typeof indexedDB === 'undefined') return;
    idbHydrationStarted = true;
    const hadUserSaveBeforeHydrate = memoryStoreCache;
    readStoreFromIdb().then(raw => {
        if (typeof raw === 'string' && raw.length > 0) {
            // Only replace cache if user hasn't already modified store during this session
            if (memoryStoreCache === hadUserSaveBeforeHydrate) {
                memoryStoreCache = parseRawStore(raw);
                clearLegacyLocalStorage();
                dispatchStoreChanged(memoryStoreCache);
                if (typeof document !== 'undefined') {
                    applyActiveCustomTheme();
                }
            }
            return;
        }
        const legacy = readLegacyLocalStorage();
        if (legacy) {
            return writeStoreToIdb(legacy).then(() => {
                clearLegacyLocalStorage();
            });
        }
        return null;
    }).catch(() => {
        // ignore IndexedDB errors
    });
};

const loadCustomThemeStore = () => {
    if (memoryStoreCache) {
        return memoryStoreCache;
    }

    if (hasDiskBridge()) {
        try {
            const diskRaw = window.EditorPreload.customThemes.loadSync();
            if (typeof diskRaw === 'string' && diskRaw.length > 0) {
                memoryStoreCache = parseRawStore(diskRaw);
                clearLegacyLocalStorage();
                return memoryStoreCache;
            }
            const legacyRaw = readLegacyLocalStorage();
            if (legacyRaw) {
                const migrated = parseRawStore(legacyRaw);
                memoryStoreCache = migrated;
                persistSerializedStore(JSON.stringify(migrated)).catch(() => {});
                return memoryStoreCache;
            }
        } catch (_e) {
            // ignore
        }
        memoryStoreCache = {themes: [], activeThemeId: null};
        return memoryStoreCache;
    }

    const legacyRaw = readLegacyLocalStorage();
    memoryStoreCache = legacyRaw ? parseRawStore(legacyRaw) : {themes: [], activeThemeId: null};
    startIdbHydration();
    return memoryStoreCache;
};

const saveCustomThemeStore = store => {
    const payload = {
        themes: (store.themes || []).map(sanitizeTheme),
        activeThemeId: store.activeThemeId || null
    };
    memoryStoreCache = payload;
    const serialized = JSON.stringify(payload);
    persistSerializedStore(serialized).catch(err => {
        console.error('Failed to persist custom themes:', err);
    });
    dispatchStoreChanged(payload);
    return payload;
};

const saveCustomThemeStoreAsync = async store => {
    const payload = saveCustomThemeStore(store);
    await lastPersistPromise;
    return payload;
};

const getActiveCustomTheme = () => {
    const store = loadCustomThemeStore();
    if (!store.activeThemeId) return null;
    return store.themes.find(t => t.id === store.activeThemeId) || null;
};

const hasActiveCustomTheme = () => Boolean(getActiveCustomTheme());

const syncIconsToDom = icons => {
    if (typeof document === 'undefined') return;
    for (const [key, selector] of Object.entries(ICON_SELECTORS)) {
        const customSrc = icons && icons[key] ? icons[key] : '';
        const elements = document.querySelectorAll(selector);
        elements.forEach(img => {
            if (!img || img.tagName !== 'IMG') return;
            if (customSrc) {
                if (!img.dataset.uliOrigSrc) {
                    img.dataset.uliOrigSrc = img.getAttribute('src') || '';
                }
                if (img.getAttribute('src') !== customSrc) {
                    img.setAttribute('src', customSrc);
                }
            } else if (img.dataset.uliOrigSrc !== undefined) {
                img.setAttribute('src', img.dataset.uliOrigSrc);
                delete img.dataset.uliOrigSrc;
            }
        });
    }
};

const destroyLottieInstance = () => {
    if (lottieInstance) {
        try {
            lottieInstance.destroy();
        } catch (_e) {
            // ignore
        }
        lottieInstance = null;
    }
    if (lottieMountedContainer && lottieMountedContainer.parentNode) {
        lottieMountedContainer.parentNode.removeChild(lottieMountedContainer);
    }
    lottieMountedContainer = null;
    lottieMountedSignature = '';
};

const syncLottieWallpaper = config => {
    if (typeof document === 'undefined') return;
    if (!config || !config.data) {
        destroyLottieInstance();
        return;
    }

    const blocksEl = document.querySelector('[class*="blocks_blocks_"]');
    if (!blocksEl) {
        if (lottieInstance) {
            destroyLottieInstance();
        }
        return;
    }

    let container = blocksEl.querySelector(`#${LOTTIE_CONTAINER_ID}`);
    if (!container) {
        container = document.createElement('div');
        container.id = LOTTIE_CONTAINER_ID;
        blocksEl.insertBefore(container, blocksEl.firstChild);
    }

    container.style.position = 'absolute';
    container.style.inset = '0';
    container.style.pointerEvents = 'none';
    container.style.zIndex = '0';
    container.style.overflow = 'hidden';
    container.style.opacity = String(config.opacity);
    container.style.filter = config.blur > 0 ? `blur(${config.blur}px)` : '';
    container.style.transform = config.blur > 0 ? 'scale(1.04)' : '';

    const preserveAspectRatio = config.size === 'contain' ?
        'xMidYMid meet' :
        (config.size === 'repeat' ? 'none' : 'xMidYMid slice');

    if (lottieMountedContainer !== container || lottieMountedSignature !== config.signature) {
        if (lottieInstance) {
            try {
                lottieInstance.destroy();
            } catch (_e) {
                // ignore
            }
            lottieInstance = null;
        }
        container.innerHTML = '';
        try {
            const clonedData = JSON.parse(JSON.stringify(config.data));
            lottieInstance = lottie.loadAnimation({
                container,
                renderer: 'svg',
                loop: true,
                autoplay: true,
                animationData: clonedData,
                rendererSettings: {
                    preserveAspectRatio
                }
            });
            lottieMountedContainer = container;
            lottieMountedSignature = config.signature;
        } catch (_e) {
            lottieInstance = null;
            lottieMountedContainer = null;
            lottieMountedSignature = '';
        }
    }

    if (lottieInstance && typeof lottieInstance.setSpeed === 'function') {
        try {
            lottieInstance.setSpeed(config.speed || 1);
        } catch (_e) {
            // ignore
        }
    }
};

const ensureDomSync = (icons, lottieConfig) => {
    const hasAnyIcon = Boolean(icons && Object.values(icons).some(Boolean));
    currentAppliedIcons = hasAnyIcon ? icons : null;
    currentLottieConfig = lottieConfig || null;

    syncIconsToDom(currentAppliedIcons);
    syncLottieWallpaper(currentLottieConfig);

    if (hasAnyIcon || currentLottieConfig) {
        if (!domObserver && typeof MutationObserver !== 'undefined' && document.body) {
            domObserver = new MutationObserver(() => {
                if (currentAppliedIcons) {
                    syncIconsToDom(currentAppliedIcons);
                }
                if (currentLottieConfig) {
                    syncLottieWallpaper(currentLottieConfig);
                }
            });
            domObserver.observe(document.body, {
                childList: true,
                subtree: true
            });
        }
    } else if (domObserver) {
        domObserver.disconnect();
        domObserver = null;
    }
};

const getOrCreateStyleEl = id => {
    let el = document.getElementById(id);
    if (!el) {
        el = document.createElement('style');
        el.id = id;
        document.head.appendChild(el);
    } else if (el.parentNode === document.head && document.head.lastElementChild !== el) {
        // Keep at end of <head> so it cleanly overrides editor styles
        document.head.appendChild(el);
    }
    return el;
};

const removeStyleEl = id => {
    const el = document.getElementById(id);
    if (el && el.parentNode) {
        el.parentNode.removeChild(el);
    }
};

/**
 * Applies a custom theme object (or clears custom theme if null).
 * @param {object | null} theme
 */
const applyCustomTheme = theme => {
    if (typeof document === 'undefined') return;

    if (!theme) {
        removeStyleEl(STYLE_BASE_ID);
        removeStyleEl(STYLE_CSS_ID);
        ensureDomSync(null, null);
        document.documentElement.removeAttribute('data-uli-custom-theme');
        refreshBlocklyFontMetrics('');
        return;
    }

    const t = sanitizeTheme(theme);
    const rules = [];
    const rootVars = [];

    if (t.useCustomAccent && t.accentColor) {
        const rgb = hexToRgb(t.accentColor);
        if (rgb) {
            const dark = shadeHex(rgb, -0.24);
            const drop = shadeHex(rgb, 0.35);
            const barHex = t.menuBarColor && hexToRgb(t.menuBarColor) ? t.menuBarColor : t.accentColor;

            rootVars.push(`--motion-primary: ${t.accentColor} !important;`);
            rootVars.push(`--motion-primary-transparent: rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.9) !important;`);
            rootVars.push(`--looks-secondary: ${t.accentColor} !important;`);
            rootVars.push(`--looks-transparent: rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.35) !important;`);
            rootVars.push(`--looks-light-transparent: rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.15) !important;`);
            rootVars.push(`--looks-secondary-dark: ${dark} !important;`);
            rootVars.push(`--extensions-primary: ${t.accentColor} !important;`);
            rootVars.push(`--extensions-tertiary: ${dark} !important;`);
            rootVars.push(`--extensions-transparent: rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.35) !important;`);
            rootVars.push(`--extensions-light: ${drop} !important;`);
            rootVars.push(`--drop-highlight: ${drop} !important;`);
            rootVars.push(`--menu-bar-background: ${barHex} !important;`);
            rootVars.push('--menu-bar-background-image: none !important;');

            const metaThemeColor = document.head.querySelector('meta[name=theme-color]');
            if (metaThemeColor) {
                metaThemeColor.setAttribute('content', barHex);
            }
            window.Recolor = {
                primary: t.accentColor
            };
            AddonHooks.recolorCallbacks.forEach(cb => {
                try {
                    cb();
                } catch (_e) {
                    // ignore
                }
            });
        }
    }

    if (rootVars.length) {
        rules.push(`:root {\n  ${rootVars.join('\n  ')}\n}`);
    }

    const hasLottieWallpaper = isValidLottieData(t.wallpaperLottieData);
    const hasImageWallpaper = !hasLottieWallpaper && Boolean(t.wallpaperDataUrl);

    if (hasImageWallpaper || hasLottieWallpaper) {
        const workspaceFillOpacity = Math.max(0.12, Math.min(0.95, 1 - t.wallpaperOpacity)).toFixed(2);

        rules.push(`
[class*="gui_body-wrapper_"] {
  position: relative;
  overflow: hidden;
}
[class*="blocks_blocks_"] {
  position: relative;
  overflow: hidden;
}
[class*="blocks_blocks_"] .injectionDiv {
  background: transparent !important;
  position: relative;
  z-index: 1;
}
[class*="blocks_blocks_"] .blocklySvg {
  background-color: transparent !important;
}
[class*="blocks_blocks_"] .blocklyMainBackground {
  fill-opacity: ${workspaceFillOpacity} !important;
}
`);
    }

    if (hasImageWallpaper) {
        const safeUrl = t.wallpaperDataUrl.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const bgSize = t.wallpaperSize === 'repeat' ? 'auto' : t.wallpaperSize;
        const bgRepeat = t.wallpaperSize === 'repeat' ? 'repeat' : 'no-repeat';
        const blurRule = t.wallpaperBlur > 0 ? `filter: blur(${t.wallpaperBlur}px); transform: scale(1.04);` : '';

        rules.push(`
[class*="blocks_blocks_"]::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image: url("${safeUrl}");
  background-size: ${bgSize};
  background-repeat: ${bgRepeat};
  background-position: center center;
  opacity: ${t.wallpaperOpacity};
  ${blurRule}
  pointer-events: none;
  z-index: 0;
}
`);
    }

    if (hasLottieWallpaper) {
        rules.push(`
#${LOTTIE_CONTAINER_ID} > svg {
  width: 100% !important;
  height: 100% !important;
  display: block;
}
`);
    }

    if (t.uiRoundness !== '' && typeof t.uiRoundness === 'number') {
        const r = `${t.uiRoundness}px`;
        rules.push(`
[class*="stage-header_stage-button_"],
[class*="sprite-selector-item_sprite-selector-item_"],
[class*="menu-bar_menu-bar-item_"],
[class*="modal_modal-content_"],
[class*="react-tabs_react-tabs__tab_"] {
  border-radius: ${r} !important;
}
`);
    }

    const resolvedFont = resolveThemeFont(t);
    let blockFontSig = '';
    if (resolvedFont.cssFontFamily) {
        if (resolvedFont.customFontDataUrl && resolvedFont.fontFaceName) {
            const safeFontUrl = resolvedFont.customFontDataUrl.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            rules.push(`
@font-face {
  font-family: "${resolvedFont.fontFaceName}";
  src: url("${safeFontUrl}");
  font-display: swap;
}
`);
        }
        rules.push(`
:root {
  --uli-theme-font: ${resolvedFont.cssFontFamily};
}
body,
button,
input,
select,
[class*="gui_"],
[class*="menu-bar_"],
[class*="modal_"],
[class*="ReactModal__Content"],
[class*="stage-header_"],
[class*="sprite-selector"],
[class*="stage-selector"],
[class*="target-pane_"],
[class*="sprite-info_"],
[class*="backpack_"],
[class*="library_"],
[class*="library-item_"],
[class*="action-menu_"],
[class*="cards_"],
[class*="monitor_"],
[class*="question_"],
[class*="asset-panel_"],
[class*="sound-editor_"],
[class*="react-tabs_"],
[class*="input_"],
[class*="button_"],
[class*="context-menu"],
[class*="theme-editor-modal_"],
.scratchCategoryMenuItem,
.scratchCategoryMenuItemLabel {
  font-family: var(--uli-theme-font) !important;
}
code,
pre,
[class*="css-textarea"],
[class*="error-message"],
[class*="custom-extension-modal_"] textarea {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
}
`);
        if (t.applyFontToBlocks !== false) {
            rules.push(`
.blocklyText,
.blocklyHtmlInput,
.blocklyFlyoutLabelText,
.blocklyWidgetDiv .goog-menuitem-content,
.blocklyDropDownDiv .goog-menuitem-content {
  font-family: var(--uli-theme-font) !important;
}
`);
            blockFontSig = `${resolvedFont.cssFontFamily}|${resolvedFont.customFontDataUrl ? resolvedFont.customFontDataUrl.length : 0}`;
        }
    }

    if (rules.length) {
        getOrCreateStyleEl(STYLE_BASE_ID).textContent = rules.join('\n');
    } else {
        removeStyleEl(STYLE_BASE_ID);
    }

    if (t.customCss && t.customCss.trim()) {
        getOrCreateStyleEl(STYLE_CSS_ID).textContent = t.customCss;
    } else {
        removeStyleEl(STYLE_CSS_ID);
    }

    const lottieConfig = hasLottieWallpaper ? {
        data: t.wallpaperLottieData,
        signature: `${t.id}:${t.wallpaperLottieName}:${t.wallpaperSize}:${t.wallpaperLottieData.layers.length}:${t.wallpaperLottieData.op || ''}:${t.wallpaperLottieData.w || ''}x${t.wallpaperLottieData.h || ''}`,
        opacity: t.wallpaperOpacity,
        blur: t.wallpaperBlur,
        size: t.wallpaperSize,
        speed: t.wallpaperLottieSpeed || 1
    } : null;

    ensureDomSync(t.icons, lottieConfig);
    document.documentElement.setAttribute('data-uli-custom-theme', t.id);

    if (resolvedFont.fontFaceName && typeof document.fonts !== 'undefined' && typeof document.fonts.load === 'function') {
        document.fonts.load(`14px "${resolvedFont.fontFaceName}"`).then(() => {
            lastAppliedBlockFontSig = '';
            refreshBlocklyFontMetrics(blockFontSig);
        }).catch(() => {
            refreshBlocklyFontMetrics(blockFontSig);
        });
    } else {
        refreshBlocklyFontMetrics(blockFontSig);
    }
};

const applyActiveCustomTheme = () => {
    const store = loadCustomThemeStore();
    if (!store.activeThemeId) {
        applyCustomTheme(null);
        return null;
    }
    const active = store.themes.find(t => t.id === store.activeThemeId) || null;
    applyCustomTheme(active);
    return active;
};

const disableActiveCustomAccent = () => {
    const store = loadCustomThemeStore();
    if (!store.activeThemeId) return;
    let changed = false;
    const nextThemes = store.themes.map(t => {
        if (t.id === store.activeThemeId && t.useCustomAccent) {
            changed = true;
            return Object.assign({}, t, {useCustomAccent: false});
        }
        return t;
    });
    if (changed) {
        try {
            saveCustomThemeStore({themes: nextThemes, activeThemeId: store.activeThemeId});
        } catch (_e) {
            // ignore
        }
    }
};

export {
    STORAGE_KEY,
    THEME_FONT_PRESETS,
    resolveThemeFont,
    isValidLottieData,
    createEmptyTheme,
    sanitizeTheme,
    loadCustomThemeStore,
    saveCustomThemeStore,
    saveCustomThemeStoreAsync,
    getActiveCustomTheme,
    hasActiveCustomTheme,
    applyCustomTheme,
    applyActiveCustomTheme,
    disableActiveCustomAccent
};
