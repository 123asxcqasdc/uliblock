import {GUI_DARK, GUI_LIGHT, Theme} from '.';
import AddonHooks from '../../addons/hooks';
import {
    applyActiveCustomTheme,
    applyCustomTheme,
    getActiveCustomTheme,
    resolveThemeFont
} from './uli-custom-themes';
import './global-styles.css';

const STANDARD_ACCENT_HEX = {
    green: '#22a630',
    red: '#ff4c4c',
    purple: '#855cd6',
    blue: '#4d97ff',
    rainbow: '#ff4c4c'
};

let lastSyncedThemeSignature = '';

const BLOCK_COLOR_NAMES = [
    // Corresponds to the name of the object in blockColors
    'motion',
    'looks',
    'sounds',
    'control',
    'event',
    'sensing',
    'pen',
    'operators',
    'data',
    'data_lists',
    'more',
    'addons'
];

/**
 * @param {string} css CSS color or var(--...)
 * @returns {string} evaluated CSS
 */
const evaluateCSS = css => {
    const variableMatch = css.match(/^var\(([\w-]+)\)$/);
    if (variableMatch) {
        return document.documentElement.style.getPropertyValue(variableMatch[1]);
    }
    return css;
};

const syncWindowThemeToMain = (effectiveTheme, customTheme) => {
    if (
        typeof window === 'undefined' ||
        !window.EditorPreload ||
        typeof window.EditorPreload.syncUiTheme !== 'function'
    ) {
        return;
    }

    const baseAccent = STANDARD_ACCENT_HEX[effectiveTheme.accent] || '#22a630';
    const useCustomAccent = Boolean(customTheme && customTheme.useCustomAccent && customTheme.accentColor);
    const accentColor = useCustomAccent ? customTheme.accentColor : baseAccent;
    const menuBarColor = useCustomAccent ?
        (customTheme.menuBarColor || customTheme.accentColor) :
        baseAccent;
    const resolvedFont = customTheme ? resolveThemeFont(customTheme) : {
        fontFaceName: '',
        cssFontFamily: '',
        customFontDataUrl: ''
    };
    const uiRoundness = customTheme && typeof customTheme.uiRoundness === 'number' ?
        customTheme.uiRoundness :
        null;

    const payload = {
        isDark: effectiveTheme.isDark(),
        accentColor,
        menuBarColor,
        fontFamily: resolvedFont.cssFontFamily || '',
        customFontFaceName: resolvedFont.fontFaceName || '',
        customFontDataUrl: resolvedFont.customFontDataUrl || '',
        uiRoundness
    };

    const sig = JSON.stringify([
        payload.isDark,
        payload.accentColor,
        payload.menuBarColor,
        payload.fontFamily,
        payload.customFontFaceName,
        payload.customFontDataUrl.length,
        payload.uiRoundness
    ]);
    if (sig === lastSyncedThemeSignature) {
        return;
    }
    lastSyncedThemeSignature = sig;
    window.EditorPreload.syncUiTheme(payload).catch(() => {});
};

/**
 * @param {Theme} theme the theme
 * @param {object | null} [previewCustomTheme] optional unsaved custom theme preview
 */
const applyGuiColors = (theme, previewCustomTheme = null) => {
    const doc = document.documentElement;
    const activeCustom = previewCustomTheme || getActiveCustomTheme();
    const effectiveTheme = activeCustom ?
        theme.set('gui', activeCustom.darkMode ? GUI_DARK : GUI_LIGHT) :
        theme;

    const defaultGuiColors = Theme.light.getGuiColors();
    for (const [name, value] of Object.entries(defaultGuiColors)) {
        doc.style.setProperty(`--${name}-default`, value);
    }

    const guiColors = effectiveTheme.getGuiColors();
    for (const [name, value] of Object.entries(guiColors)) {
        doc.style.setProperty(`--${name}`, value);
    }

    const blockColors = effectiveTheme.getBlockColors();
    doc.style.setProperty('--editorTheme3-blockText', blockColors.text);
    doc.style.setProperty('--editorTheme3-inputColor', blockColors.textField);
    doc.style.setProperty('--editorTheme3-inputColor-text', blockColors.textFieldText);
    for (const color of BLOCK_COLOR_NAMES) {
        doc.style.setProperty(`--editorTheme3-${color}-primary`, blockColors[color].primary);
        doc.style.setProperty(`--editorTheme3-${color}-secondary`, blockColors[color].secondary);
        doc.style.setProperty(`--editorTheme3-${color}-tertiary`, blockColors[color].tertiary);
        doc.style.setProperty(`--editorTheme3-${color}-field-background`, blockColors[color].quaternary);
    }

    // Some browsers will color their interfaces to match theme-color, so if we make it the same color as our
    // menu bar, it'll look pretty cool.
    let metaThemeColor = document.head.querySelector('meta[name=theme-color]');
    if (!metaThemeColor) {
        metaThemeColor = document.createElement('meta');
        metaThemeColor.setAttribute('name', 'theme-color');
        document.head.appendChild(metaThemeColor);
    }
    metaThemeColor.setAttribute('content', evaluateCSS(guiColors['menu-bar-background']));

    // a horrible hack for icons...
    window.Recolor = {
        primary: guiColors['looks-secondary']
    };
    AddonHooks.recolorCallbacks.forEach(i => i());

    // Re-apply active UliBlock custom theme on top of base theme variables
    if (previewCustomTheme) {
        applyCustomTheme(previewCustomTheme);
    } else {
        applyActiveCustomTheme();
        syncWindowThemeToMain(effectiveTheme, activeCustom);
    }

    let isDarkMode = effectiveTheme.isDark();
    if (!isDarkMode && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const computedScheme = window.getComputedStyle(doc).getPropertyValue('--color-scheme');
        if (computedScheme && computedScheme.trim().toLowerCase() === 'dark') {
            isDarkMode = true;
        }
    }
    doc.setAttribute('data-uli-theme-mode', isDarkMode ? 'dark' : 'light');
};

export {
    applyGuiColors
};
