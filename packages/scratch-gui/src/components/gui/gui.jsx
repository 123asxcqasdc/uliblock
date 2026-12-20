import classNames from 'classnames';
import omit from 'lodash.omit';
import PropTypes from 'prop-types';
import React from 'react';
import {defineMessages, FormattedMessage, injectIntl, intlShape} from 'react-intl';
import {connect} from 'react-redux';
import MediaQuery from 'react-responsive';
import {Tab, Tabs, TabList, TabPanel} from 'react-tabs';
import tabStyles from 'react-tabs/style/react-tabs.css';
import VM from 'scratch-vm';

import Blocks from '../../containers/blocks.jsx';
import CostumeTab from '../../containers/costume-tab.jsx';
import TargetPane from '../../containers/target-pane.jsx';
import SoundTab from '../../containers/sound-tab.jsx';
import StageWrapper from '../../containers/stage-wrapper.jsx';
import Loader from '../loader/loader.jsx';
import Box from '../box/box.jsx';
import MenuBar from '../menu-bar/menu-bar.jsx';
import CostumeLibrary from '../../containers/costume-library.jsx';
import BackdropLibrary from '../../containers/backdrop-library.jsx';
import Watermark from '../../containers/watermark.jsx';

import Backpack from '../../containers/backpack.jsx';
import BrowserModal from '../browser-modal/browser-modal.jsx';
import TipsLibrary from '../../containers/tips-library.jsx';
import Cards from '../../containers/cards.jsx';
import Alerts from '../../containers/alerts.jsx';
import DragLayer from '../../containers/drag-layer.jsx';
import ConnectionModal from '../../containers/connection-modal.jsx';
import TelemetryModal from '../telemetry-modal/telemetry-modal.jsx';
import TWUsernameModal from '../../containers/tw-username-modal.jsx';
import TWSettingsModal from '../../containers/tw-settings-modal.jsx';
import TWSecurityManager from '../../containers/tw-security-manager.jsx';
import TWCustomExtensionModal from '../../containers/tw-custom-extension-modal.jsx';
import TWRestorePointManager from '../../containers/tw-restore-point-manager.jsx';
import TWFontsModal from '../../containers/tw-fonts-modal.jsx';
import TWUnknownPlatformModal from '../../containers/tw-unknown-platform-modal.jsx';
import TWInvalidProjectModal from '../../containers/tw-invalid-project-modal.jsx';
import UliThemeEditorModal from '../../containers/uli-theme-editor-modal.jsx';
import UliSb3ExplorerModal from '../../containers/uli-sb3-explorer-modal.jsx';
import UliSendScriptModal from '../../containers/uli-send-script-modal.jsx';
import UliCleanupModal from '../../containers/uli-cleanup-modal.jsx';
import UliUlilockModal from '../../containers/uli-ulilock-modal.jsx';
import UliResourceOptimizerModal from '../../containers/uli-resource-optimizer-modal.jsx';

import {STAGE_SIZE_MODES, FIXED_WIDTH, UNCONSTRAINED_NON_STAGE_WIDTH} from '../../lib/layout-constants';
import {resolveStageSize} from '../../lib/screen-utils';
import {Theme} from '../../lib/themes';
import {
    playEditorIntro,
    cancelEditorIntro,
    whenEditorPaletteReady
} from '../../lib/uli-editor-intro';
import {isUliReducedMotion} from '../../lib/uli-animations';
import {setRightPaneCollapsed} from '../../reducers/stage-size';

import {isRendererSupported, isBrowserSupported} from '../../lib/tw-environment-support-prober';

import styles from './gui.css';
import addExtensionIcon from './icon--extensions.svg';
import expandPaneIcon from './icon--expand-pane.svg';
import codeIcon from '!!../../lib/tw-recolor/build!./icon--code.svg';
import costumesIcon from '!!../../lib/tw-recolor/build!./icon--costumes.svg';
import soundsIcon from '!!../../lib/tw-recolor/build!./icon--sounds.svg';

const messages = defineMessages({
    addExtension: {
        id: 'gui.gui.addExtension',
        description: 'Button to add an extension in the target pane',
        defaultMessage: 'Add Extension'
    }
});

const getFullscreenBackgroundColor = () => {
    const params = new URLSearchParams(location.search);
    if (params.has('fullscreen-background')) {
        return params.get('fullscreen-background');
    }
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return '#111';
    }
    return 'white';
};

const fullscreenBackgroundColor = getFullscreenBackgroundColor();

const LOADER_EXIT_DURATION_MS = 480;
const RIGHT_PANE_ANIM_DURATION_MS = 280;
const RIGHT_PANE_ANIM_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const TAB_TRANSITION_DURATION_MS = 340;
const TAB_TRANSITION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

const isReducedMotion = isUliReducedMotion;

const emitWindowResize = () => {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('resize'));
    }
};

const stripIds = root => {
    if (!root || !(root instanceof Element)) return;
    if (root.hasAttribute('id')) {
        root.removeAttribute('id');
    }
    const withIds = root.querySelectorAll('[id]');
    for (let i = 0; i < withIds.length; i++) {
        withIds[i].removeAttribute('id');
    }
};

const cloneTabPanelSnapshot = sourceEl => {
    if (!sourceEl || typeof sourceEl.cloneNode !== 'function') return null;
    try {
        const clone = sourceEl.cloneNode(true);
        stripIds(clone);

        const origCanvases = sourceEl.querySelectorAll('canvas');
        const cloneCanvases = clone.querySelectorAll('canvas');
        for (let i = 0; i < origCanvases.length; i++) {
            const src = origCanvases[i];
            const dst = cloneCanvases[i];
            if (!dst || src.width <= 0 || src.height <= 0) continue;
            dst.width = src.width;
            dst.height = src.height;
            try {
                const ctx = dst.getContext('2d');
                if (ctx) {
                    ctx.drawImage(src, 0, 0);
                }
            } catch {
                // Ignore WebGL preserveDrawingBuffer / tainted canvas limitations
            }
        }

        const origInputs = sourceEl.querySelectorAll('input, textarea');
        const cloneInputs = clone.querySelectorAll('input, textarea');
        for (let i = 0; i < origInputs.length; i++) {
            if (cloneInputs[i]) {
                cloneInputs[i].value = origInputs[i].value;
                if (origInputs[i].tagName === 'TEXTAREA') {
                    cloneInputs[i].textContent = origInputs[i].value;
                }
            }
        }

        return {
            clone,
            scrollTop: sourceEl.scrollTop || 0
        };
    } catch {
        return null;
    }
};

const getTranslateX = el => {
    if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return 0;
    const transform = window.getComputedStyle(el).transform;
    if (!transform || transform === 'none') return 0;
    const match2d = transform.match(/^matrix\(([^)]+)\)$/);
    if (match2d) {
        const parts = match2d[1].split(',').map(Number);
        return Number.isFinite(parts[4]) ? parts[4] : 0;
    }
    const match3d = transform.match(/^matrix3d\(([^)]+)\)$/);
    if (match3d) {
        const parts = match3d[1].split(',').map(Number);
        return Number.isFinite(parts[12]) ? parts[12] : 0;
    }
    return 0;
};

class GUIComponent extends React.Component {
    constructor (props) {
        super(props);
        const isBusy = Boolean(props.loading || props.isCreating);
        const initiallyCollapsed = Boolean(props.rightPaneCollapsed);
        const bootLoader = typeof window !== 'undefined' ? window.__uliBootLoader : null;
        const bootPending = Boolean(
            !props.isPlayerOnly &&
            !props.children &&
            bootLoader &&
            typeof bootLoader.isComplete === 'function' &&
            !bootLoader.isComplete()
        );
        const shouldHidePaletteInitially = Boolean(
            !isReducedMotion() &&
            !props.isPlayerOnly &&
            !props.children &&
            props.activeTabIndex === 0
        );
        this.state = {
            prevBusy: isBusy,
            bootPending,
            bootTransition: bootPending,
            stage2Hold: false,
            paletteHold: shouldHidePaletteInitially,
            paletteIntroHidden: shouldHidePaletteInitially,
            loaderExiting: false,
            activeLoaderMessageId: props.isCreating ? 'gui.loader.creating' : 'gui.loader.headline',
            rightPanePhase: initiallyCollapsed ? 'collapsed' : 'expanded',
            rightPaneOverlayWidthPx: null,
            rightPaneInnerWidthPx: null,
            rightPaneHiddenDuringPrep: false
        };
        this.pageWrapperEl = null;
        this.tabViewportEl = null;
        this.rightPaneEl = null;
        this.rightPaneInnerEl = null;
        this.loaderExitTimer = null;
        this.stage2HoldTimer = null;
        this.unsubscribeBoot = null;
        this.cancelPaletteWait = null;
        this.introRaf = null;
        this.introAnimations = [];
        this.hasPlayedInitialIntro = isBusy || bootPending;
        this.tabTransitionToken = 0;
        this.tabTransitionAnims = [];
        this.tabLeavingClone = null;
        this.rightPaneAnims = [];
        this.rightPaneAnimToken = 0;
        this.lastExpandedPaneWidth = null;
        this.lastExpandedInnerWidth = null;
        this.lastExpandedPadL = 8;
        this.lastExpandedPadR = 8;
        this.setPageWrapperRef = this.setPageWrapperRef.bind(this);
        this.setTabViewportRef = this.setTabViewportRef.bind(this);
        this.setRightPaneRef = this.setRightPaneRef.bind(this);
        this.setRightPaneInnerRef = this.setRightPaneInnerRef.bind(this);
        this.startLoaderExit = this.startLoaderExit.bind(this);
        this.revealEditorWhenReady = this.revealEditorWhenReady.bind(this);
        this.cancelPendingPaletteWait = this.cancelPendingPaletteWait.bind(this);
    }

    componentDidMount () {
        const isBusy = Boolean(this.props.loading || this.props.isCreating);
        const bootLoader = typeof window !== 'undefined' ? window.__uliBootLoader : null;
        if (this.state.bootPending && bootLoader && typeof bootLoader.onComplete === 'function') {
            this.unsubscribeBoot = bootLoader.onComplete(() => {
                this.unsubscribeBoot = null;
                const stillBusy = Boolean(this.props.loading || this.props.isCreating);
                if (stillBusy) {
                    this.setState({
                        bootPending: false,
                        stage2Hold: false
                    });
                    return;
                }
                if (isReducedMotion()) {
                    this.setState({
                        bootPending: false,
                        bootTransition: false,
                        stage2Hold: false,
                        paletteHold: false,
                        paletteIntroHidden: false,
                        loaderExiting: false
                    });
                    if (!this.hasPlayedInitialIntro && !this.props.isPlayerOnly && !this.props.children) {
                        this.hasPlayedInitialIntro = true;
                        this.scheduleEditorIntro();
                    }
                    return;
                }
                this.setState({
                    bootPending: false,
                    stage2Hold: true
                });
                if (this.stage2HoldTimer) {
                    clearTimeout(this.stage2HoldTimer);
                }
                this.stage2HoldTimer = setTimeout(() => {
                    this.stage2HoldTimer = null;
                    this.setState({stage2Hold: false}, () => {
                        if (!this.props.loading && !this.props.isCreating) {
                            this.revealEditorWhenReady(this.state.activeLoaderMessageId);
                        }
                    });
                }, 900);
            });
        } else if (!isBusy && !this.props.isPlayerOnly && !this.props.children && !this.hasPlayedInitialIntro) {
            this.hasPlayedInitialIntro = true;
            this.revealEditorWhenReady(this.state.activeLoaderMessageId);
        }
    }

    static getDerivedStateFromProps (nextProps, prevState) {
        const isBusy = Boolean(nextProps.loading || nextProps.isCreating);
        if (isBusy && !prevState.prevBusy) {
            const shouldHidePalette = Boolean(
                !isReducedMotion() &&
                !nextProps.isPlayerOnly &&
                !nextProps.children &&
                nextProps.activeTabIndex === 0
            );
            return {
                prevBusy: true,
                loaderExiting: false,
                stage2Hold: false,
                paletteHold: shouldHidePalette,
                paletteIntroHidden: shouldHidePalette,
                bootTransition: prevState.bootPending ? prevState.bootTransition : false,
                activeLoaderMessageId: nextProps.isCreating ? 'gui.loader.creating' : 'gui.loader.headline'
            };
        }
        if (isBusy !== prevState.prevBusy) {
            return {
                prevBusy: isBusy
            };
        }
        return null;
    }

    cancelPendingPaletteWait () {
        if (this.cancelPaletteWait) {
            this.cancelPaletteWait();
            this.cancelPaletteWait = null;
        }
    }

    revealEditorWhenReady (msgId, {withLoader = true} = {}) {
        this.cancelPendingPaletteWait();

        const shouldWaitForPalette = Boolean(
            !isReducedMotion() &&
            !this.props.isPlayerOnly &&
            !this.props.children &&
            this.props.activeTabIndex === 0 &&
            this.pageWrapperEl
        );

        if (!shouldWaitForPalette) {
            if (this.state.paletteHold || this.state.paletteIntroHidden) {
                this.setState({
                    paletteHold: false,
                    paletteIntroHidden: false
                });
            }
            if (withLoader) {
                this.startLoaderExit(msgId);
            } else if (!this.props.isPlayerOnly && !this.props.children) {
                this.hasPlayedInitialIntro = true;
                this.scheduleEditorIntro();
            }
            return;
        }

        this.setState({
            paletteHold: Boolean(withLoader),
            paletteIntroHidden: true,
            activeLoaderMessageId: msgId
        });

        this.cancelPaletteWait = whenEditorPaletteReady(
            this.pageWrapperEl,
            {vm: this.props.vm},
            () => {
                this.cancelPaletteWait = null;
                if (
                    this.props.loading ||
                    this.props.isCreating ||
                    this.state.bootPending ||
                    this.state.stage2Hold
                ) {
                    return;
                }
                if (withLoader) {
                    this.setState({paletteHold: false}, () => {
                        this.startLoaderExit(msgId);
                    });
                } else {
                    this.hasPlayedInitialIntro = true;
                    this.scheduleEditorIntro();
                }
            }
        );
    }

    startLoaderExit (msgId) {
        if (isReducedMotion()) {
            this.setState({
                loaderExiting: false,
                bootTransition: false,
                stage2Hold: false,
                paletteHold: false,
                paletteIntroHidden: false
            });
            this.hasPlayedInitialIntro = true;
            return;
        }
        this.setState({
            loaderExiting: true,
            paletteHold: false,
            activeLoaderMessageId: msgId
        });
        if (this.loaderExitTimer) {
            clearTimeout(this.loaderExitTimer);
        }
        this.loaderExitTimer = setTimeout(() => {
            this.loaderExitTimer = null;
            this.setState({
                loaderExiting: false,
                bootTransition: false
            });
        }, LOADER_EXIT_DURATION_MS);

        if (!this.props.isPlayerOnly && !this.props.children) {
            this.hasPlayedInitialIntro = true;
            this.scheduleEditorIntro();
        }
    }

    getSnapshotBeforeUpdate (prevProps) {
        if (
            prevProps.activeTabIndex !== this.props.activeTabIndex &&
            !isReducedMotion() &&
            this.tabViewportEl &&
            typeof this.tabViewportEl.animate === 'function'
        ) {
            const fromIndex = prevProps.activeTabIndex;
            const toIndex = this.props.activeTabIndex;
            if (fromIndex === 3 && this.tabViewportEl._uliLeavingVarManager) {
                const captured = this.tabViewportEl._uliLeavingVarManager;
                this.tabViewportEl._uliLeavingVarManager = null;
                if (captured && captured.clone) {
                    stripIds(captured.clone);
                    return {
                        fromIndex,
                        toIndex,
                        clone: captured.clone,
                        scrollTop: captured.scrollTop || 0
                    };
                }
            }
            let prevPanel = null;
            if (fromIndex === 3) {
                prevPanel = this.tabViewportEl.querySelector('.sa-var-manager');
            } else {
                const panels = this.tabViewportEl.querySelectorAll(':scope > [role="tabpanel"]');
                prevPanel = panels[fromIndex] || null;
            }
            if (prevPanel) {
                const snapshot = cloneTabPanelSnapshot(prevPanel);
                if (snapshot && snapshot.clone) {
                    return {
                        fromIndex,
                        toIndex,
                        clone: snapshot.clone,
                        scrollTop: snapshot.scrollTop
                    };
                }
            }
        }
        if (this.tabViewportEl && this.tabViewportEl._uliLeavingVarManager) {
            this.tabViewportEl._uliLeavingVarManager = null;
        }
        return null;
    }

    componentDidUpdate (prevProps, _prevState, tabSnapshot) {
        const wasBusy = Boolean(prevProps.loading || prevProps.isCreating);
        const isBusy = Boolean(this.props.loading || this.props.isCreating);

        if (isBusy && !wasBusy) {
            this.cancelPendingPaletteWait();
            if (this.loaderExitTimer) {
                clearTimeout(this.loaderExitTimer);
                this.loaderExitTimer = null;
            }
            if (this.stage2HoldTimer) {
                clearTimeout(this.stage2HoldTimer);
                this.stage2HoldTimer = null;
            }
            if (this.introRaf) {
                cancelAnimationFrame(this.introRaf);
                this.introRaf = null;
            }
            cancelEditorIntro(this.introAnimations);
            this.introAnimations = [];
        } else if (isBusy && prevProps.isCreating !== this.props.isCreating) {
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                activeLoaderMessageId: this.props.isCreating ? 'gui.loader.creating' : 'gui.loader.headline'
            });
        } else if (wasBusy && !isBusy) {
            const msgId = prevProps.isCreating ? 'gui.loader.creating' : 'gui.loader.headline';
            if (this.state.bootPending) {
                // eslint-disable-next-line react/no-did-update-set-state
                this.setState({activeLoaderMessageId: msgId});
            } else {
                this.revealEditorWhenReady(msgId);
            }
        }

        if (prevProps.activeTabIndex !== this.props.activeTabIndex && this.props.activeTabIndex !== 0) {
            const wasHoldingForPalette = Boolean(this.state.paletteHold);
            this.cancelPendingPaletteWait();
            if (this.state.paletteHold || this.state.paletteIntroHidden) {
                // eslint-disable-next-line react/no-did-update-set-state
                this.setState({
                    paletteHold: false,
                    paletteIntroHidden: false
                }, () => {
                    if (wasHoldingForPalette && !isBusy && !this.state.bootPending && !this.state.stage2Hold) {
                        this.startLoaderExit(this.state.activeLoaderMessageId);
                    }
                });
            }
        }

        if (tabSnapshot && tabSnapshot.clone && prevProps.activeTabIndex !== this.props.activeTabIndex) {
            this.runTabSlideTransition(tabSnapshot);
        }

        if (Boolean(this.props.rightPaneCollapsed) !== Boolean(prevProps.rightPaneCollapsed)) {
            if (this.props.rightPaneCollapsed) {
                this.startRightPaneCollapse();
            } else {
                this.startRightPaneExpand();
            }
        }
    }

    componentWillUnmount () {
        this.cancelPendingPaletteWait();
        if (this.unsubscribeBoot) {
            this.unsubscribeBoot();
            this.unsubscribeBoot = null;
        }
        if (this.stage2HoldTimer) {
            clearTimeout(this.stage2HoldTimer);
            this.stage2HoldTimer = null;
        }
        if (this.loaderExitTimer) {
            clearTimeout(this.loaderExitTimer);
            this.loaderExitTimer = null;
        }
        if (this.introRaf) {
            cancelAnimationFrame(this.introRaf);
            this.introRaf = null;
        }
        this.tabTransitionToken++;
        this.cancelTabTransition();
        this.rightPaneAnimToken++;
        this.cancelRightPaneAnimations();
        cancelEditorIntro(this.introAnimations);
        this.introAnimations = [];
    }

    cancelTabTransition () {
        if (this.tabTransitionAnims && this.tabTransitionAnims.length) {
            this.tabTransitionAnims.forEach(anim => {
                try {
                    anim.cancel();
                } catch {
                    // Ignore
                }
            });
            this.tabTransitionAnims = [];
        }
        if (this.tabLeavingClone && this.tabLeavingClone.parentNode) {
            this.tabLeavingClone.remove();
        }
        this.tabLeavingClone = null;
    }

    runTabSlideTransition (tabSnapshot) {
        if (!this.tabViewportEl || !tabSnapshot || !tabSnapshot.clone) return;
        const {fromIndex, toIndex, clone, scrollTop} = tabSnapshot;
        if (fromIndex === toIndex) return;

        this.cancelTabTransition();
        const token = ++this.tabTransitionToken;

        let enteringPanel = null;
        if (toIndex === 3) {
            enteringPanel = this.tabViewportEl.querySelector('.sa-var-manager');
        } else {
            const panels = this.tabViewportEl.querySelectorAll(':scope > [role="tabpanel"]');
            enteringPanel = panels[toIndex] || null;
        }
        if (!enteringPanel || typeof enteringPanel.animate !== 'function') {
            return;
        }

        const rawDir = toIndex > fromIndex ? 1 : -1;
        const dir = this.props.isRtl ? -rawDir : rawDir;
        const leaveEndX = `${-100 * dir}%`;
        const enterStartX = `${100 * dir}%`;

        clone.classList.add(styles.tabTransitionLeaving);
        enteringPanel.classList.add(styles.tabTransitionEntering);
        this.tabViewportEl.appendChild(clone);
        if (scrollTop) {
            clone.scrollTop = scrollTop;
        }
        this.tabLeavingClone = clone;

        const leaveAnim = clone.animate([
            {transform: 'translate3d(0%, 0, 0)'},
            {transform: `translate3d(${leaveEndX}, 0, 0)`}
        ], {
            duration: TAB_TRANSITION_DURATION_MS,
            easing: TAB_TRANSITION_EASING,
            fill: 'forwards'
        });

        const enterAnim = enteringPanel.animate([
            {transform: `translate3d(${enterStartX}, 0, 0)`},
            {transform: 'translate3d(0%, 0, 0)'}
        ], {
            duration: TAB_TRANSITION_DURATION_MS,
            easing: TAB_TRANSITION_EASING
        });

        this.tabTransitionAnims = [leaveAnim, enterAnim];

        Promise.all([leaveAnim.finished, enterAnim.finished]).then(() => {
            if (token !== this.tabTransitionToken) return;
            enteringPanel.classList.remove(styles.tabTransitionEntering);
            this.cancelTabTransition();
        }).catch(() => {
            enteringPanel.classList.remove(styles.tabTransitionEntering);
        });
    }

    cancelRightPaneAnimations () {
        if (this.rightPaneAnims && this.rightPaneAnims.length) {
            this.rightPaneAnims.forEach(anim => {
                try {
                    anim.cancel();
                } catch {
                    // Ignore
                }
            });
            this.rightPaneAnims = [];
        }
    }

    startRightPaneCollapse () {
        const token = ++this.rightPaneAnimToken;
        if (
            isReducedMotion() ||
            !this.rightPaneEl ||
            !this.rightPaneInnerEl ||
            typeof this.rightPaneEl.animate !== 'function'
        ) {
            this.cancelRightPaneAnimations();
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                rightPanePhase: 'collapsed',
                rightPaneOverlayWidthPx: null,
                rightPaneInnerWidthPx: null,
                rightPaneHiddenDuringPrep: false
            }, emitWindowResize);
            return;
        }

        const paneRect = this.rightPaneEl.getBoundingClientRect();
        const innerRect = this.rightPaneInnerEl.getBoundingClientRect();
        const cs = window.getComputedStyle(this.rightPaneEl);
        const startW = Math.max(0, paneRect.width || this.lastExpandedPaneWidth || 424);
        const startPadL = parseFloat(cs.paddingLeft) || this.lastExpandedPadL || 8;
        const startPadR = parseFloat(cs.paddingRight) || this.lastExpandedPadR || 8;
        const innerW = Math.max(240, innerRect.width || this.lastExpandedInnerWidth || 408);
        const parsedOpacity = parseFloat(cs.opacity);
        const startOpacity = Number.isFinite(parsedOpacity) ? parsedOpacity : 1;
        const startTx = getTranslateX(this.rightPaneEl);
        const endTx = this.props.isRtl ? -startW : startW;

        if (this.state.rightPanePhase === 'expanded' && startW > 0) {
            this.lastExpandedPaneWidth = startW;
            this.lastExpandedInnerWidth = innerW;
            this.lastExpandedPadL = startPadL;
            this.lastExpandedPadR = startPadR;
        }

        this.cancelRightPaneAnimations();
        // eslint-disable-next-line react/no-did-update-set-state
        this.setState({
            rightPanePhase: 'animating',
            rightPaneOverlayWidthPx: Math.round(startW),
            rightPaneInnerWidthPx: Math.round(innerW),
            rightPaneHiddenDuringPrep: false
        }, () => {
            if (token !== this.rightPaneAnimToken || !this.rightPaneEl || !this.rightPaneInnerEl) return;
            const paneAnim = this.rightPaneEl.animate([
                {
                    transform: `translate3d(${startTx}px, 0, 0)`,
                    opacity: startOpacity
                },
                {
                    transform: `translate3d(${endTx}px, 0, 0)`,
                    opacity: 0
                }
            ], {
                duration: RIGHT_PANE_ANIM_DURATION_MS,
                easing: RIGHT_PANE_ANIM_EASING,
                fill: 'forwards'
            });
            this.rightPaneAnims = [paneAnim];

            paneAnim.finished.then(() => {
                if (token !== this.rightPaneAnimToken) return;
                this.setState({
                    rightPanePhase: 'collapsed',
                    rightPaneOverlayWidthPx: null,
                    rightPaneInnerWidthPx: null,
                    rightPaneHiddenDuringPrep: false
                }, () => {
                    this.cancelRightPaneAnimations();
                    if (this.rightPaneEl) {
                        this.rightPaneEl.style.width = '';
                        this.rightPaneEl.style.opacity = '';
                    }
                    if (this.rightPaneInnerEl) this.rightPaneInnerEl.style.width = '';
                    emitWindowResize();
                });
            }).catch(() => {});
        });
    }

    startRightPaneExpand () {
        const token = ++this.rightPaneAnimToken;
        if (
            isReducedMotion() ||
            !this.rightPaneEl ||
            !this.rightPaneInnerEl ||
            typeof this.rightPaneEl.animate !== 'function'
        ) {
            this.cancelRightPaneAnimations();
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                rightPanePhase: 'expanded',
                rightPaneOverlayWidthPx: null,
                rightPaneInnerWidthPx: null,
                rightPaneHiddenDuringPrep: false
            }, () => {
                if (this.rightPaneEl) {
                    this.rightPaneEl.style.width = '';
                    this.rightPaneEl.style.opacity = '';
                }
                if (this.rightPaneInnerEl) this.rightPaneInnerEl.style.width = '';
                emitWindowResize();
            });
            return;
        }

        const wasAnimating = this.state.rightPanePhase === 'animating';
        const cs = window.getComputedStyle(this.rightPaneEl);
        const parsedOpacity = parseFloat(cs.opacity);
        const currentTx = wasAnimating ? getTranslateX(this.rightPaneEl) : null;
        const currentOpacity = wasAnimating && Number.isFinite(parsedOpacity) ? parsedOpacity : 0;

        this.cancelRightPaneAnimations();
        // eslint-disable-next-line react/no-did-update-set-state
        this.setState({
            rightPanePhase: 'animating',
            rightPaneOverlayWidthPx: this.lastExpandedPaneWidth ? Math.round(this.lastExpandedPaneWidth) : null,
            rightPaneInnerWidthPx: this.lastExpandedInnerWidth ? Math.round(this.lastExpandedInnerWidth) : null,
            rightPaneHiddenDuringPrep: !wasAnimating
        }, () => {
            if (token !== this.rightPaneAnimToken || !this.rightPaneEl || !this.rightPaneInnerEl) return;
            const measuredPane = this.rightPaneEl.getBoundingClientRect().width;
            const measuredInner = this.rightPaneInnerEl.getBoundingClientRect().width;
            const targetInnerW = Math.max(240, Math.round(this.lastExpandedInnerWidth || measuredInner || 408));
            const targetPadL = Number.isFinite(this.lastExpandedPadL) ? this.lastExpandedPadL : 8;
            const targetPadR = Number.isFinite(this.lastExpandedPadR) ? this.lastExpandedPadR : 8;
            const targetW = Math.max(
                targetInnerW + targetPadL + targetPadR,
                Math.round(this.lastExpandedPaneWidth || measuredPane || (targetInnerW + targetPadL + targetPadR))
            );

            this.rightPaneEl.style.width = `${targetW}px`;
            this.rightPaneInnerEl.style.width = `${targetInnerW}px`;
            this.rightPaneEl.style.opacity = '';

            const defaultStartTx = this.props.isRtl ? -targetW : targetW;
            const startTx = currentTx !== null ? currentTx : defaultStartTx;

            const paneAnim = this.rightPaneEl.animate([
                {
                    transform: `translate3d(${startTx}px, 0, 0)`,
                    opacity: currentOpacity
                },
                {
                    transform: 'translate3d(0px, 0, 0)',
                    opacity: 1
                }
            ], {
                duration: RIGHT_PANE_ANIM_DURATION_MS,
                easing: RIGHT_PANE_ANIM_EASING,
                fill: 'forwards'
            });
            this.rightPaneAnims = [paneAnim];

            paneAnim.finished.then(() => {
                if (token !== this.rightPaneAnimToken) return;
                this.setState({
                    rightPanePhase: 'expanded',
                    rightPaneOverlayWidthPx: null,
                    rightPaneInnerWidthPx: null,
                    rightPaneHiddenDuringPrep: false
                }, () => {
                    this.cancelRightPaneAnimations();
                    if (this.rightPaneEl) {
                        this.rightPaneEl.style.width = '';
                        this.rightPaneEl.style.opacity = '';
                    }
                    if (this.rightPaneInnerEl) this.rightPaneInnerEl.style.width = '';
                    emitWindowResize();
                });
            }).catch(() => {});
        });
    }

    setPageWrapperRef (el) {
        this.pageWrapperEl = el;
    }

    setTabViewportRef (el) {
        this.tabViewportEl = el;
    }

    setRightPaneRef (el) {
        this.rightPaneEl = el;
    }

    setRightPaneInnerRef (el) {
        this.rightPaneInnerEl = el;
    }

    scheduleEditorIntro () {
        if (this.introRaf) {
            cancelAnimationFrame(this.introRaf);
        }
        this.introRaf = requestAnimationFrame(() => {
            this.introRaf = null;
            if (!this.pageWrapperEl) return;
            cancelEditorIntro(this.introAnimations);
            this.introAnimations = playEditorIntro(this.pageWrapperEl, {
                isRtl: this.props.isRtl
            });
            if (this.state.paletteIntroHidden) {
                this.setState({paletteIntroHidden: false});
            }
        });
    }

    render () {
        const props = this.props;
        const {
            accountNavOpen,
            activeTabIndex,
            alertsVisible,
            authorId,
            authorThumbnailUrl,
            authorUsername,
            basePath,
            backdropLibraryVisible,
            backpackHost,
            backpackVisible,
            blocksId,
            blocksTabVisible,
            cardsVisible,
            canChangeLanguage,
            canChangeTheme,
            canCreateNew,
            canEditTitle,
            canManageFiles,
            canRemix,
            canSave,
            canCreateCopy,
            canShare,
            canUseCloud,
            children,
            connectionModalVisible,
            costumeLibraryVisible,
            costumesTabVisible,
            customStageSize,
            enableCommunity,
            intl,
            isCreating,
            isEmbedded,
            isFullScreen,
            isPlayerOnly,
            isRtl,
            isShared,
            isWindowFullScreen,
            isTelemetryEnabled,
            isTotallyNormal,
            loading,
            logo,
            renderLogin,
            rightPaneCollapsed,
            onClickAbout,
            onClickAccountNav,
            onCloseAccountNav,
            onClickAddonSettings,
            onClickDesktopSettings,
            onClickNewWindow,
            onClickPackager,
            onExpandRightPane,
            onLogOut,
            onOpenRegistration,
            onToggleLoginOpen,
            onActivateCostumesTab,
            onActivateSoundsTab,
            onActivateTab,
            onClickLogo,
            onExtensionButtonClick,
            onOpenCustomExtensionModal,
            onProjectTelemetryEvent,
            onRequestCloseBackdropLibrary,
            onRequestCloseCostumeLibrary,
            onRequestCloseTelemetryModal,
            onSeeCommunity,
            onShare,
            onShowPrivacyPolicy,
            onStartSelectingFileUpload,
            onTelemetryModalCancel,
            onTelemetryModalOptIn,
            onTelemetryModalOptOut,
            securityManager,
            showComingSoon,
            showOpenFilePicker,
            showSaveFilePicker,
            soundsTabVisible,
            stageSizeMode,
            targetIsStage,
            telemetryModalVisible,
            theme,
            tipsLibraryVisible,
            usernameModalVisible,
            settingsModalVisible,
            customExtensionModalVisible,
            fontsModalVisible,
            unknownPlatformModalVisible,
            invalidProjectModalVisible,
            themeEditorModalVisible,
            sb3ExplorerModalVisible,
            sendScriptModalVisible,
            cleanupProjectModalVisible,
            ulilockModalVisible,
            resourceOptimizerModalVisible,
            vm,
            ...componentProps
        } = omit(props, 'dispatch');
        if (children) {
            return <Box {...componentProps}>{children}</Box>;
        }

        const isLoaderShown = Boolean(
            loading ||
            isCreating ||
            this.state.bootPending ||
            this.state.stage2Hold ||
            this.state.paletteHold ||
            this.state.loaderExiting
        );
        const isLoaderExiting = Boolean(
            !loading &&
            !isCreating &&
            !this.state.bootPending &&
            !this.state.stage2Hold &&
            !this.state.paletteHold &&
            this.state.loaderExiting
        );
        const loaderMessageId = isCreating ?
            'gui.loader.creating' :
            (loading ? 'gui.loader.headline' : this.state.activeLoaderMessageId);

        const tabClassNames = {
            tabs: styles.tabs,
            tab: classNames(tabStyles.reactTabsTab, styles.tab),
            tabList: classNames(tabStyles.reactTabsTabList, styles.tabList),
            tabPanel: classNames(tabStyles.reactTabsTabPanel, styles.tabPanel),
            tabPanelSelected: classNames(tabStyles.reactTabsTabPanelSelected, styles.isSelected),
            tabSelected: classNames(tabStyles.reactTabsTabSelected, styles.isSelected)
        };

        const unconstrainedWidth = (
            UNCONSTRAINED_NON_STAGE_WIDTH +
            FIXED_WIDTH +
            Math.max(0, customStageSize.width - FIXED_WIDTH)
        );
        return (<MediaQuery minWidth={unconstrainedWidth}>{isUnconstrained => {
            const stageSize = resolveStageSize(stageSizeMode, isUnconstrained);

            const alwaysEnabledModals = (
                <React.Fragment>
                    <TWSecurityManager securityManager={securityManager} />
                    <TWRestorePointManager />
                    {usernameModalVisible && <TWUsernameModal />}
                    {settingsModalVisible && <TWSettingsModal />}
                    {customExtensionModalVisible && <TWCustomExtensionModal />}
                    {fontsModalVisible && <TWFontsModal />}
                    {unknownPlatformModalVisible && <TWUnknownPlatformModal />}
                    {invalidProjectModalVisible && <TWInvalidProjectModal />}
                    {themeEditorModalVisible && <UliThemeEditorModal />}
                    {sb3ExplorerModalVisible && <UliSb3ExplorerModal />}
                    {sendScriptModalVisible && <UliSendScriptModal />}
                    {cleanupProjectModalVisible && <UliCleanupModal />}
                    {ulilockModalVisible && <UliUlilockModal />}
                    {resourceOptimizerModalVisible && <UliResourceOptimizerModal />}
                </React.Fragment>
            );

            return isPlayerOnly ? (
                <React.Fragment>
                    {/* TW: When the window is fullscreen, use an element to display the background color */}
                    {/* The default color for transparency is inconsistent between browsers and there isn't an existing */}
                    {/* element for us to style that fills the entire screen. */}
                    {isWindowFullScreen ? (
                        <div
                            className={styles.fullscreenBackground}
                            style={{
                                backgroundColor: fullscreenBackgroundColor
                            }}
                        />
                    ) : null}
                    <StageWrapper
                        isFullScreen={isFullScreen}
                        isEmbedded={isEmbedded}
                        isRendererSupported={isRendererSupported()}
                        isRtl={isRtl}
                        loading={loading}
                        stageSize={STAGE_SIZE_MODES.full}
                        vm={vm}
                    >
                        {alertsVisible ? (
                            <Alerts className={styles.alertsContainer} />
                        ) : null}
                    </StageWrapper>
                    {alwaysEnabledModals}
                </React.Fragment>
            ) : (
                <Box
                    className={classNames(styles.pageWrapper, {
                        [styles.paletteIntroHidden]: this.state.paletteIntroHidden
                    })}
                    componentRef={this.setPageWrapperRef}
                    dir={isRtl ? 'rtl' : 'ltr'}
                    style={{
                        minWidth: 1024 + Math.max(0, customStageSize.width - 480),
                        minHeight: 640 + Math.max(0, customStageSize.height - 360)
                    }}
                    {...componentProps}
                >
                    {alwaysEnabledModals}
                    {telemetryModalVisible ? (
                        <TelemetryModal
                            isRtl={isRtl}
                            isTelemetryEnabled={isTelemetryEnabled}
                            onCancel={onTelemetryModalCancel}
                            onOptIn={onTelemetryModalOptIn}
                            onOptOut={onTelemetryModalOptOut}
                            onRequestClose={onRequestCloseTelemetryModal}
                            onShowPrivacyPolicy={onShowPrivacyPolicy}
                        />
                    ) : null}
                    {isLoaderShown ? (
                        <Loader
                            bootTransition={this.state.bootTransition}
                            isExiting={isLoaderExiting}
                            isFullScreen
                            messageId={loaderMessageId}
                            waitForBoot={this.state.bootPending}
                        />
                    ) : null}
                {isBrowserSupported() ? null : (
                    <BrowserModal
                        isRtl={isRtl}
                        onClickDesktopSettings={onClickDesktopSettings}
                    />
                )}
                {tipsLibraryVisible ? (
                    <TipsLibrary />
                ) : null}
                {cardsVisible ? (
                    <Cards />
                ) : null}
                {alertsVisible ? (
                    <Alerts className={styles.alertsContainer} />
                ) : null}
                {connectionModalVisible ? (
                    <ConnectionModal
                        vm={vm}
                    />
                ) : null}
                {costumeLibraryVisible ? (
                    <CostumeLibrary
                        vm={vm}
                        onRequestClose={onRequestCloseCostumeLibrary}
                    />
                ) : null}
                {backdropLibraryVisible ? (
                    <BackdropLibrary
                        vm={vm}
                        onRequestClose={onRequestCloseBackdropLibrary}
                    />
                ) : null}
                <MenuBar
                    accountNavOpen={accountNavOpen}
                    authorId={authorId}
                    authorThumbnailUrl={authorThumbnailUrl}
                    authorUsername={authorUsername}
                    canChangeLanguage={canChangeLanguage}
                    canChangeTheme={canChangeTheme}
                    canCreateCopy={canCreateCopy}
                    canCreateNew={canCreateNew}
                    canEditTitle={canEditTitle}
                    canManageFiles={canManageFiles}
                    canRemix={canRemix}
                    canSave={canSave}
                    canShare={canShare}
                    className={styles.menuBarPosition}
                    enableCommunity={enableCommunity}
                    isShared={isShared}
                    isTotallyNormal={isTotallyNormal}
                    logo={logo}
                    renderLogin={renderLogin}
                    showComingSoon={showComingSoon}
                    showOpenFilePicker={showOpenFilePicker}
                    showSaveFilePicker={showSaveFilePicker}
                    onClickAbout={onClickAbout}
                    onClickAccountNav={onClickAccountNav}
                    onClickAddonSettings={onClickAddonSettings}
                    onClickDesktopSettings={onClickDesktopSettings}
                    onClickNewWindow={onClickNewWindow}
                    onClickPackager={onClickPackager}
                    onClickLogo={onClickLogo}
                    onCloseAccountNav={onCloseAccountNav}
                    onLogOut={onLogOut}
                    onOpenRegistration={onOpenRegistration}
                    onProjectTelemetryEvent={onProjectTelemetryEvent}
                    onSeeCommunity={onSeeCommunity}
                    onShare={onShare}
                    onStartSelectingFileUpload={onStartSelectingFileUpload}
                    onToggleLoginOpen={onToggleLoginOpen}
                />
                <Box className={styles.bodyWrapper}>
                    <Box className={styles.flexWrapper}>
                        <Box className={styles.editorWrapper}>
                            {rightPaneCollapsed && !isFullScreen && !isEmbedded ? (
                                <button
                                    aria-label={
                                        intl && intl.locale && intl.locale.toLowerCase().startsWith('ru') ?
                                            'Развернуть правую панель' :
                                            'Expand right panel'
                                    }
                                    className={styles.expandRightPaneButton}
                                    title={
                                        intl && intl.locale && intl.locale.toLowerCase().startsWith('ru') ?
                                            'Развернуть правую панель' :
                                            'Expand right panel'
                                    }
                                    type="button"
                                    onClick={onExpandRightPane}
                                >
                                    <img
                                        alt=""
                                        className={styles.expandRightPaneIcon}
                                        draggable={false}
                                        src={expandPaneIcon}
                                    />
                                </button>
                            ) : null}
                            <Tabs
                                forceRenderTabPanel
                                className={tabClassNames.tabs}
                                selectedIndex={activeTabIndex}
                                selectedTabClassName={tabClassNames.tabSelected}
                                selectedTabPanelClassName={tabClassNames.tabPanelSelected}
                                onSelect={onActivateTab}
                            >
                                <TabList className={tabClassNames.tabList}>
                                    <Tab className={tabClassNames.tab}>
                                        <img
                                            draggable={false}
                                            src={codeIcon()}
                                        />
                                        <FormattedMessage
                                            defaultMessage="Code"
                                            description="Button to get to the code panel"
                                            id="gui.gui.codeTab"
                                        />
                                    </Tab>
                                    <Tab
                                        className={tabClassNames.tab}
                                        onClick={onActivateCostumesTab}
                                    >
                                        <img
                                            draggable={false}
                                            src={costumesIcon()}
                                        />
                                        {targetIsStage ? (
                                            <FormattedMessage
                                                defaultMessage="Backdrops"
                                                description="Button to get to the backdrops panel"
                                                id="gui.gui.backdropsTab"
                                            />
                                        ) : (
                                            <FormattedMessage
                                                defaultMessage="Costumes"
                                                description="Button to get to the costumes panel"
                                                id="gui.gui.costumesTab"
                                            />
                                        )}
                                    </Tab>
                                    <Tab
                                        className={tabClassNames.tab}
                                        onClick={onActivateSoundsTab}
                                    >
                                        <img
                                            draggable={false}
                                            src={soundsIcon()}
                                        />
                                        <FormattedMessage
                                            defaultMessage="Sounds"
                                            description="Button to get to the sounds panel"
                                            id="gui.gui.soundsTab"
                                        />
                                    </Tab>
                                </TabList>
                                <Box
                                    className={styles.tabPanelsViewport}
                                    componentRef={this.setTabViewportRef}
                                >
                                    <TabPanel className={tabClassNames.tabPanel}>
                                        <Box className={styles.blocksWrapper}>
                                            <Blocks
                                                key={`${blocksId}/${theme.id}`}
                                                canUseCloud={canUseCloud}
                                                grow={1}
                                                isVisible={blocksTabVisible}
                                                options={{
                                                    media: `${basePath}static/${theme.getBlocksMediaFolder()}/`
                                                }}
                                                stageSize={stageSize}
                                                onOpenCustomExtensionModal={onOpenCustomExtensionModal}
                                                theme={theme}
                                                vm={vm}
                                            />
                                        </Box>
                                        <Box className={styles.extensionButtonContainer}>
                                            <button
                                                className={styles.extensionButton}
                                                title={intl.formatMessage(messages.addExtension)}
                                                onClick={onExtensionButtonClick}
                                            >
                                                <img
                                                    className={styles.extensionButtonIcon}
                                                    draggable={false}
                                                    src={addExtensionIcon}
                                                />
                                            </button>
                                        </Box>
                                        <Box className={styles.watermark}>
                                            <Watermark />
                                        </Box>
                                    </TabPanel>
                                    <TabPanel className={tabClassNames.tabPanel}>
                                        {costumesTabVisible ? <CostumeTab
                                            vm={vm}
                                        /> : null}
                                    </TabPanel>
                                    <TabPanel className={tabClassNames.tabPanel}>
                                        {soundsTabVisible ? <SoundTab vm={vm} /> : null}
                                    </TabPanel>
                                </Box>
                            </Tabs>
                            {backpackVisible ? (
                                <Backpack host={backpackHost} />
                            ) : null}
                        </Box>

                        {(() => {
                            const phase = this.state.rightPanePhase;
                            const isAnimating = phase === 'animating';
                            const isCollapsed = phase === 'collapsed';
                            let paneStyle;
                            let innerStyle;
                            if (isAnimating) {
                                paneStyle = {};
                                if (this.state.rightPaneOverlayWidthPx !== null) {
                                    paneStyle.width = `${this.state.rightPaneOverlayWidthPx}px`;
                                }
                                if (this.state.rightPaneHiddenDuringPrep) {
                                    paneStyle.opacity = 0;
                                }
                                innerStyle = this.state.rightPaneInnerWidthPx !== null ?
                                    {width: `${this.state.rightPaneInnerWidthPx}px`, flexShrink: 0} :
                                    {width: 'max-content', flexShrink: 0};
                            }
                            return (
                                <Box
                                    aria-hidden={isCollapsed || undefined}
                                    className={classNames(
                                        styles.stageAndTargetWrapper,
                                        styles[stageSize],
                                        {
                                            [styles.stageAndTargetAnimating]: isAnimating,
                                            [styles.stageAndTargetCollapsed]: isCollapsed
                                        }
                                    )}
                                    componentRef={this.setRightPaneRef}
                                    style={paneStyle}
                                >
                                    <Box
                                        className={styles.stageAndTargetInner}
                                        componentRef={this.setRightPaneInnerRef}
                                        style={innerStyle}
                                    >
                                        <StageWrapper
                                            isFullScreen={isFullScreen}
                                            isRendererSupported={isRendererSupported()}
                                            isRtl={isRtl}
                                            stageSize={stageSize}
                                            vm={vm}
                                        />
                                        <Box className={styles.targetWrapper}>
                                            <TargetPane
                                                stageSize={stageSize}
                                                vm={vm}
                                            />
                                        </Box>
                                    </Box>
                                </Box>
                            );
                        })()}
                    </Box>
                </Box>
                <DragLayer />
            </Box>
            );
        }}</MediaQuery>);
    }
}

GUIComponent.propTypes = {
    accountNavOpen: PropTypes.bool,
    activeTabIndex: PropTypes.number,
    authorId: PropTypes.oneOfType([PropTypes.string, PropTypes.bool]), // can be false
    authorThumbnailUrl: PropTypes.string,
    authorUsername: PropTypes.oneOfType([PropTypes.string, PropTypes.bool]), // can be false
    backdropLibraryVisible: PropTypes.bool,
    backpackHost: PropTypes.string,
    backpackVisible: PropTypes.bool,
    basePath: PropTypes.string,
    blocksTabVisible: PropTypes.bool,
    blocksId: PropTypes.string,
    canChangeLanguage: PropTypes.bool,
    canChangeTheme: PropTypes.bool,
    canCreateCopy: PropTypes.bool,
    canCreateNew: PropTypes.bool,
    canEditTitle: PropTypes.bool,
    canManageFiles: PropTypes.bool,
    canRemix: PropTypes.bool,
    canSave: PropTypes.bool,
    canShare: PropTypes.bool,
    canUseCloud: PropTypes.bool,
    cardsVisible: PropTypes.bool,
    children: PropTypes.node,
    costumeLibraryVisible: PropTypes.bool,
    costumesTabVisible: PropTypes.bool,
    customStageSize: PropTypes.shape({
        width: PropTypes.number,
        height: PropTypes.number
    }),
    enableCommunity: PropTypes.bool,
    intl: intlShape.isRequired,
    isCreating: PropTypes.bool,
    isEmbedded: PropTypes.bool,
    isFullScreen: PropTypes.bool,
    isPlayerOnly: PropTypes.bool,
    isRtl: PropTypes.bool,
    isShared: PropTypes.bool,
    isWindowFullScreen: PropTypes.bool,
    isTotallyNormal: PropTypes.bool,
    loading: PropTypes.bool,
    logo: PropTypes.string,
    onActivateCostumesTab: PropTypes.func,
    onActivateSoundsTab: PropTypes.func,
    onActivateTab: PropTypes.func,
    onClickAccountNav: PropTypes.func,
    onClickAddonSettings: PropTypes.func,
    onClickDesktopSettings: PropTypes.func,
    onClickNewWindow: PropTypes.func,
    onClickPackager: PropTypes.func,
    onClickLogo: PropTypes.func,
    onCloseAccountNav: PropTypes.func,
    onExtensionButtonClick: PropTypes.func,
    onExpandRightPane: PropTypes.func,
    onOpenCustomExtensionModal: PropTypes.func,
    onLogOut: PropTypes.func,
    onOpenRegistration: PropTypes.func,
    onRequestCloseBackdropLibrary: PropTypes.func,
    onRequestCloseCostumeLibrary: PropTypes.func,
    onRequestCloseTelemetryModal: PropTypes.func,
    onSeeCommunity: PropTypes.func,
    onShare: PropTypes.func,
    onShowPrivacyPolicy: PropTypes.func,
    onStartSelectingFileUpload: PropTypes.func,
    onTabSelect: PropTypes.func,
    onTelemetryModalCancel: PropTypes.func,
    onTelemetryModalOptIn: PropTypes.func,
    onTelemetryModalOptOut: PropTypes.func,
    onToggleLoginOpen: PropTypes.func,
    renderLogin: PropTypes.func,
    rightPaneCollapsed: PropTypes.bool,
    securityManager: PropTypes.shape({}),
    showComingSoon: PropTypes.bool,
    showOpenFilePicker: PropTypes.func,
    showSaveFilePicker: PropTypes.func,
    soundsTabVisible: PropTypes.bool,
    stageSizeMode: PropTypes.oneOf(Object.keys(STAGE_SIZE_MODES)),
    targetIsStage: PropTypes.bool,
    telemetryModalVisible: PropTypes.bool,
    theme: PropTypes.instanceOf(Theme),
    tipsLibraryVisible: PropTypes.bool,
    usernameModalVisible: PropTypes.bool,
    settingsModalVisible: PropTypes.bool,
    customExtensionModalVisible: PropTypes.bool,
    fontsModalVisible: PropTypes.bool,
    unknownPlatformModalVisible: PropTypes.bool,
    invalidProjectModalVisible: PropTypes.bool,
    themeEditorModalVisible: PropTypes.bool,
    sb3ExplorerModalVisible: PropTypes.bool,
    sendScriptModalVisible: PropTypes.bool,
    cleanupProjectModalVisible: PropTypes.bool,
    ulilockModalVisible: PropTypes.bool,
    resourceOptimizerModalVisible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired
};
GUIComponent.defaultProps = {
    backpackHost: null,
    backpackVisible: false,
    basePath: './',
    blocksId: 'original',
    canChangeLanguage: true,
    canChangeTheme: true,
    canCreateNew: false,
    canEditTitle: false,
    canManageFiles: true,
    canRemix: false,
    canSave: false,
    canCreateCopy: false,
    canShare: false,
    canUseCloud: false,
    enableCommunity: false,
    isCreating: false,
    isShared: false,
    isTotallyNormal: false,
    loading: false,
    showComingSoon: false,
    stageSizeMode: STAGE_SIZE_MODES.large
};

const mapStateToProps = state => ({
    customStageSize: state.scratchGui.customStageSize,
    isWindowFullScreen: state.scratchGui.tw.isWindowFullScreen,
    // This is the button's mode, as opposed to the actual current state
    blocksId: state.scratchGui.timeTravel.year.toString(),
    rightPaneCollapsed: Boolean(state.scratchGui.stageSize.rightPaneCollapsed),
    stageSizeMode: state.scratchGui.stageSize.stageSize,
    theme: state.scratchGui.theme.theme
});

const mapDispatchToProps = dispatch => ({
    onExpandRightPane: () => dispatch(setRightPaneCollapsed(false))
});

export default injectIntl(connect(
    mapStateToProps,
    mapDispatchToProps
)(GUIComponent));
