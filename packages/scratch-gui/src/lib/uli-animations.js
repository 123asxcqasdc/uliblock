const STORAGE_KEY = 'tw:uli-disable-animations';
const CHANGE_EVENT = 'uliblock:animations-changed';
const NO_ANIMATIONS_CLASS = 'uli-no-animations';

export const areUliAnimationsDisabled = () => {
    try {
        return typeof window !== 'undefined' &&
            typeof window.localStorage !== 'undefined' &&
            window.localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
};

export const syncUliAnimationsClass = () => {
    if (typeof document === 'undefined' || !document.documentElement) return;
    document.documentElement.classList.toggle(NO_ANIMATIONS_CLASS, areUliAnimationsDisabled());
};

export const setUliAnimationsDisabled = disabled => {
    const next = Boolean(disabled);
    try {
        if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
            if (next) {
                window.localStorage.setItem(STORAGE_KEY, 'true');
            } else {
                window.localStorage.removeItem(STORAGE_KEY);
            }
        }
    } catch {
        // Ignore storage quota/privacy mode errors
    }
    syncUliAnimationsClass();
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
            window.dispatchEvent(new CustomEvent(CHANGE_EVENT, {detail: {disabled: next}}));
        } catch {
            // Ignore CustomEvent issues
        }
    }
};

export const isUliReducedMotion = () => {
    if (areUliAnimationsDisabled()) return true;
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
};

export const subscribeUliAnimationsChanged = listener => {
    if (typeof window === 'undefined' || typeof listener !== 'function') {
        return () => {};
    }
    const onCustom = event => {
        const disabled = event && event.detail ? Boolean(event.detail.disabled) : areUliAnimationsDisabled();
        listener(disabled);
    };
    const onStorage = event => {
        if (event && event.key === STORAGE_KEY) {
            syncUliAnimationsClass();
            listener(areUliAnimationsDisabled());
        }
    };
    window.addEventListener(CHANGE_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
        window.removeEventListener(CHANGE_EVENT, onCustom);
        window.removeEventListener('storage', onStorage);
    };
};

// Apply immediately at import time so loader and initial layout respect the saved setting
syncUliAnimationsClass();
