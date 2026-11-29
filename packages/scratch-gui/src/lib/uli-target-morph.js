export const isReducedMotion = () => (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const num = (value, fallback = 0) => {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const lerpPx = (a, b, t) => `${(num(a) + (num(b) - num(a)) * t).toFixed(2)}px`;

export const findTargetCardElement = (paneEl, targetId) => {
    if (!paneEl || !targetId) return null;
    const nodes = paneEl.querySelectorAll('[data-target-id]');
    for (const node of nodes) {
        if (node.getAttribute('data-target-id') === String(targetId)) {
            return node;
        }
    }
    return null;
};

export const getTargetCardMetrics = (el, paneEl) => {
    if (!el || !paneEl) return null;
    const paneRect = paneEl.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    const cs = window.getComputedStyle(el);
    const className = typeof el.className === 'string' ? el.className : '';
    return {
        left: rect.left - paneRect.left,
        top: rect.top - paneRect.top,
        width: rect.width,
        height: rect.height,
        borderTopLeftRadius: cs.borderTopLeftRadius || '8px',
        borderTopRightRadius: cs.borderTopRightRadius || '8px',
        borderBottomRightRadius: cs.borderBottomRightRadius || '8px',
        borderBottomLeftRadius: cs.borderBottomLeftRadius || '8px',
        borderTopWidth: cs.borderTopWidth || '2px',
        borderRightWidth: cs.borderRightWidth || '2px',
        borderBottomWidth: cs.borderBottomWidth || '2px',
        borderLeftWidth: cs.borderLeftWidth || '2px',
        isStage: className.includes('stage-selector_stage-selector_')
    };
};

export const buildTargetMorphKeyframes = (from, to) => {
    const isCrossType = from.isStage !== to.isStage;
    const midX = (from.left + to.left) * 0.5;
    const midY = (from.top + to.top) * 0.5;
    const midW = (from.width + to.width) * 0.5;
    const midH = (from.height + to.height) * 0.5;
    const midScale = isCrossType ? 1.035 : 1.018;

    return [
        {
            offset: 0,
            transform: `translate3d(${from.left.toFixed(2)}px, ${from.top.toFixed(2)}px, 0) scale(1)`,
            width: `${from.width.toFixed(2)}px`,
            height: `${from.height.toFixed(2)}px`,
            borderTopLeftRadius: from.borderTopLeftRadius,
            borderTopRightRadius: from.borderTopRightRadius,
            borderBottomRightRadius: from.borderBottomRightRadius,
            borderBottomLeftRadius: from.borderBottomLeftRadius,
            borderTopWidth: from.borderTopWidth,
            borderRightWidth: from.borderRightWidth,
            borderBottomWidth: from.borderBottomWidth,
            borderLeftWidth: from.borderLeftWidth,
            backgroundColor: 'transparent',
            boxShadow: '0 0 0 4px var(--looks-transparent)',
            opacity: 1
        },
        {
            offset: 0.45,
            transform: `translate3d(${midX.toFixed(2)}px, ${midY.toFixed(2)}px, 0) scale(${midScale})`,
            width: `${midW.toFixed(2)}px`,
            height: `${midH.toFixed(2)}px`,
            borderTopLeftRadius: lerpPx(from.borderTopLeftRadius, to.borderTopLeftRadius, 0.5),
            borderTopRightRadius: lerpPx(from.borderTopRightRadius, to.borderTopRightRadius, 0.5),
            borderBottomRightRadius: lerpPx(from.borderBottomRightRadius, to.borderBottomRightRadius, 0.5),
            borderBottomLeftRadius: lerpPx(from.borderBottomLeftRadius, to.borderBottomLeftRadius, 0.5),
            borderTopWidth: lerpPx(from.borderTopWidth, to.borderTopWidth, 0.5),
            borderRightWidth: lerpPx(from.borderRightWidth, to.borderRightWidth, 0.5),
            borderBottomWidth: lerpPx(from.borderBottomWidth, to.borderBottomWidth, 0.5),
            borderLeftWidth: lerpPx(from.borderLeftWidth, to.borderLeftWidth, 0.5),
            backgroundColor: isCrossType ? 'var(--looks-transparent)' : 'transparent',
            boxShadow: isCrossType ?
                '0 0 0 7px var(--looks-transparent)' :
                '0 0 0 5px var(--looks-transparent)',
            opacity: 1
        },
        {
            offset: 0.84,
            transform: `translate3d(${to.left.toFixed(2)}px, ${to.top.toFixed(2)}px, 0) scale(1)`,
            width: `${to.width.toFixed(2)}px`,
            height: `${to.height.toFixed(2)}px`,
            borderTopLeftRadius: to.borderTopLeftRadius,
            borderTopRightRadius: to.borderTopRightRadius,
            borderBottomRightRadius: to.borderBottomRightRadius,
            borderBottomLeftRadius: to.borderBottomLeftRadius,
            borderTopWidth: to.borderTopWidth,
            borderRightWidth: to.borderRightWidth,
            borderBottomWidth: to.borderBottomWidth,
            borderLeftWidth: to.borderLeftWidth,
            backgroundColor: 'transparent',
            boxShadow: '0 0 0 4px var(--looks-transparent)',
            opacity: 1
        },
        {
            offset: 1,
            transform: `translate3d(${to.left.toFixed(2)}px, ${to.top.toFixed(2)}px, 0) scale(1)`,
            width: `${to.width.toFixed(2)}px`,
            height: `${to.height.toFixed(2)}px`,
            borderTopLeftRadius: to.borderTopLeftRadius,
            borderTopRightRadius: to.borderTopRightRadius,
            borderBottomRightRadius: to.borderBottomRightRadius,
            borderBottomLeftRadius: to.borderBottomLeftRadius,
            borderTopWidth: to.borderTopWidth,
            borderRightWidth: to.borderRightWidth,
            borderBottomWidth: to.borderBottomWidth,
            borderLeftWidth: to.borderLeftWidth,
            backgroundColor: 'transparent',
            boxShadow: '0 0 0 4px var(--looks-transparent)',
            opacity: 0
        }
    ];
};

export const animateTargetSelectionMorph = ({
    paneEl,
    morphEl,
    fromMetrics,
    toEl,
    onRevealTarget
}) => {
    if (!paneEl || !morphEl || !fromMetrics || !toEl) return null;
    if (isReducedMotion() || typeof morphEl.animate !== 'function') return null;

    const toMetrics = getTargetCardMetrics(toEl, paneEl);
    if (!toMetrics) return null;

    const isCrossType = fromMetrics.isStage !== toMetrics.isStage;
    const duration = isCrossType ? 380 : 290;
    const keyframes = buildTargetMorphKeyframes(fromMetrics, toMetrics);

    toEl.setAttribute('data-uli-morph-incoming', 'true');
    morphEl.style.opacity = '1';

    let anim = null;
    try {
        anim = morphEl.animate(keyframes, {
            duration,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards'
        });
    } catch {
        toEl.removeAttribute('data-uli-morph-incoming');
        morphEl.style.opacity = '0';
        return null;
    }

    const revealTimer = setTimeout(() => {
        if (toEl && toEl.isConnected) {
            toEl.removeAttribute('data-uli-morph-incoming');
        }
        if (onRevealTarget) onRevealTarget();
    }, Math.max(40, duration - 70));

    const cleanup = () => {
        clearTimeout(revealTimer);
        if (toEl && toEl.isConnected) {
            toEl.removeAttribute('data-uli-morph-incoming');
        }
        if (morphEl) {
            morphEl.style.opacity = '0';
        }
    };

    anim.onfinish = cleanup;
    anim.oncancel = cleanup;

    return {
        anim,
        cancel: () => {
            clearTimeout(revealTimer);
            try {
                anim.cancel();
            } catch {
                // ignore
            }
            cleanup();
        }
    };
};
