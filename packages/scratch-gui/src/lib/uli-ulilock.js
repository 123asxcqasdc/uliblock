const MAGIC_BYTES = [0x55, 0x4c, 0x49, 0x4c, 0x4f, 0x43, 0x4b, 0x31]; // "ULILOCK1"
const textDecoder = new TextDecoder('utf-8', {fatal: false});

/**
 * Convert ArrayBuffer / TypedArray / Buffer-like input to Uint8Array without copying when possible.
 * @param {ArrayBuffer|ArrayBufferView} data
 * @returns {Uint8Array|null}
 */
export const toUint8Array = data => {
    if (!data) return null;
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) {
        return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    return null;
};

/**
 * Check whether binary project data starts with the ULILOCK1 magic header.
 * @param {ArrayBuffer|ArrayBufferView} data
 * @returns {boolean}
 */
export const isUliLockBuffer = data => {
    const bytes = toUint8Array(data);
    if (!bytes || bytes.length < MAGIC_BYTES.length + 4) {
        return false;
    }
    for (let i = 0; i < MAGIC_BYTES.length; i++) {
        if (bytes[i] !== MAGIC_BYTES[i]) {
            return false;
        }
    }
    return true;
};

/**
 * Read public metadata (version & optional hint) from a ULILOCK1 buffer.
 * @param {ArrayBuffer|ArrayBufferView} data
 * @returns {{isUliLock: boolean, version: number, hint: string}}
 */
export const parseUliLockHeader = data => {
    const bytes = toUint8Array(data);
    if (!isUliLockBuffer(bytes)) {
        return {isUliLock: false, version: 0, hint: ''};
    }
    try {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const headerLen = view.getUint32(MAGIC_BYTES.length, false);
        if (headerLen === 0 || headerLen > 65536 || MAGIC_BYTES.length + 4 + headerLen > bytes.length) {
            return {isUliLock: true, version: 1, hint: ''};
        }
        const headerSlice = bytes.subarray(MAGIC_BYTES.length + 4, MAGIC_BYTES.length + 4 + headerLen);
        const header = JSON.parse(textDecoder.decode(headerSlice));
        return {
            isUliLock: true,
            version: Number(header.v) || 1,
            hint: typeof header.hint === 'string' ? header.hint : ''
        };
    } catch (_e) {
        return {isUliLock: true, version: 1, hint: ''};
    }
};

/**
 * Evaluate password strength (0..3) for UI feedback.
 * @param {string} password
 * @returns {0|1|2|3}
 */
export const getPasswordStrength = password => {
    if (!password) return 0;
    let score = 0;
    if (password.length >= 6) score++;
    if (password.length >= 10) score++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password) && (/\d/.test(password) || /[^A-Za-z0-9]/.test(password))) {
        score++;
    }
    if (score === 0) return 1;
    return Math.min(3, score);
};

let pendingUnlockSession = null;

export const requestUlilockUnlock = ({data, fileName, fileId, openModal}) => new Promise((resolve, reject) => {
    if (pendingUnlockSession && pendingUnlockSession.reject) {
        const abortErr = new Error('Replaced by newer UliLock request');
        abortErr.name = 'AbortError';
        pendingUnlockSession.reject(abortErr);
    }

    const bytes = toUint8Array(data);
    const meta = parseUliLockHeader(bytes);

    pendingUnlockSession = {
        mode: 'unlock',
        data: bytes,
        fileName: fileName || 'project.ulilk',
        fileId: fileId || null,
        hint: meta.hint || '',
        resolve,
        reject
    };

    if (typeof openModal === 'function') {
        openModal();
    } else {
        window.dispatchEvent(new CustomEvent('uliblock:open-ulilock-modal'));
    }
});

export const consumePendingUlilockSession = () => {
    const sess = pendingUnlockSession;
    pendingUnlockSession = null;
    return sess;
};

export const isDesktopUliLockAvailable = () => Boolean(
    typeof window !== 'undefined' &&
    window.EditorPreload &&
    window.EditorPreload.ulilock
);
