import React from 'react';
import {FormattedMessage, injectIntl, intlShape, defineMessages} from 'react-intl';
import {connect} from 'react-redux';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import bindAll from 'lodash.bindall';
import styles from './loader.css';
import {getIsLoadingWithId} from '../../reducers/project-state';
import {Theme, GUI_DARK, ACCENT_GREEN, ACCENT_RAINBOW} from '../../lib/themes';
import {getActiveCustomTheme} from '../../lib/themes/uli-custom-themes';
import {isUliReducedMotion} from '../../lib/uli-animations';
import uliblockLogo from './uliblock-logo.svg';

const ULIBLOCK_DEFAULT_GREEN = '#22a630';

const STANDARD_LIGHT_BG = {
    green: '#22a630',
    blue: '#4d97ff',
    purple: '#855cd6',
    red: '#ff4c4c',
    rainbow: '#855cd6'
};

const STANDARD_DARK_BG = {
    green: '#1e1e1e',
    blue: '#24426b',
    purple: '#3b2861',
    red: '#592020',
    rainbow: '#1e1e1e'
};

const parseHexLuminance = color => {
    if (typeof color !== 'string') return 0.2;
    const trimmed = color.trim();
    const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!hexMatch) return 0.2;
    let hex = hexMatch[1];
    if (hex.length === 3) {
        hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    return (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
};

const resolveLoaderThemeAppearance = (theme, customTheme) => {
    const hasCustomAccent = Boolean(
        customTheme &&
        customTheme.useCustomAccent &&
        (customTheme.menuBarColor || customTheme.accentColor)
    );
    const hasCustomDark = Boolean(customTheme && customTheme.darkMode);
    const guiMode = theme ? theme.gui : 'light';
    const accent = theme ? theme.accent : ACCENT_GREEN;

    // Default theme (light + green, no custom accent/dark override): keep UliBlock green unchanged
    const isDefaultTheme =
        !hasCustomAccent &&
        !hasCustomDark &&
        guiMode !== GUI_DARK &&
        accent === ACCENT_GREEN;

    if (isDefaultTheme) {
        return {
            color: ULIBLOCK_DEFAULT_GREEN,
            rainbow: false,
            isLightBg: false
        };
    }

    if (hasCustomAccent) {
        const color = (customTheme.menuBarColor && customTheme.menuBarColor.trim()) ||
            customTheme.accentColor.trim();
        return {
            color,
            rainbow: false,
            isLightBg: parseHexLuminance(color) > 0.65
        };
    }

    const isDark = guiMode === GUI_DARK || hasCustomDark;
    const isRainbow = accent === ACCENT_RAINBOW;
    const palette = isDark ? STANDARD_DARK_BG : STANDARD_LIGHT_BG;
    const color = palette[accent] || (isDark ? STANDARD_DARK_BG.green : ULIBLOCK_DEFAULT_GREEN);

    return {
        color,
        rainbow: isRainbow,
        isLightBg: parseHexLuminance(color) > 0.65
    };
};

const mainMessages = {
    'gui.loader.headline': (
        <FormattedMessage
            defaultMessage="Loading Project"
            description="Main loading message"
            id="gui.loader.headline"
        />
    ),
    'gui.loader.creating': (
        <FormattedMessage
            defaultMessage="Creating Project"
            description="Main creating message"
            id="gui.loader.creating"
        />
    )
};

const messages = defineMessages({
    projectData: {
        defaultMessage: 'Loading project …',
        description: 'Appears when loading project data, but not assets yet',
        id: 'tw.loader.projectData'
    },
    downloadingAssets: {
        defaultMessage: 'Downloading assets ({complete}/{total}) …',
        description: 'Appears when loading project assets from a project on a remote website',
        id: 'tw.loader.downloadingAssets'
    },
    loadingAssets: {
        defaultMessage: 'Loading assets ({complete}/{total}) …',
        description: 'Appears when loading project assets from a project file on the user\'s computer',
        id: 'tw.loader.loadingAssets'
    }
});

// Because progress events are fired so often during the very performance-critical loading
// process and React updates are very slow, we bypass React for updating the progress bar.

class LoaderComponent extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleAssetProgress',
            'handleProjectLoaded',
            'handleCustomThemeChanged',
            'bottomBarRef',
            'barInnerRef',
            'messageBaseRef',
            'messageFillRef'
        ]);
        this.bottomBarEl = null;
        this.barInnerEl = null;
        this.messageBaseEl = null;
        this.messageFillEl = null;
        this.ignoreProgress = false;
        this.stage2Raf1 = 0;
        this.stage2Raf2 = 0;
        this.state = {
            stage2Active: Boolean(!props.waitForBoot && isUliReducedMotion()),
            customTheme: getActiveCustomTheme()
        };
    }
    componentDidMount () {
        this.handleAssetProgress(
            this.props.vm.runtime.finishedAssetRequests,
            this.props.vm.runtime.totalAssetRequests
        );
        this.props.vm.on('ASSET_PROGRESS', this.handleAssetProgress);
        this.props.vm.runtime.on('PROJECT_LOADED', this.handleProjectLoaded);
        if (typeof window !== 'undefined') {
            window.addEventListener('uliblock:custom-theme-changed', this.handleCustomThemeChanged);
        }

        if (!this.props.waitForBoot && !this.state.stage2Active) {
            this.scheduleStage2Activate();
        }
    }
    componentDidUpdate (prevProps) {
        if (prevProps.waitForBoot && !this.props.waitForBoot) {
            if (isUliReducedMotion()) {
                // eslint-disable-next-line react/no-did-update-set-state
                this.setState({stage2Active: true});
            } else {
                this.scheduleStage2Activate();
            }
        }
        if (!prevProps.isExiting && this.props.isExiting) {
            this.setBarProgress(100);
        }
    }
    componentWillUnmount () {
        this.props.vm.off('ASSET_PROGRESS', this.handleAssetProgress);
        this.props.vm.runtime.off('PROJECT_LOADED', this.handleProjectLoaded);
        if (typeof window !== 'undefined') {
            window.removeEventListener('uliblock:custom-theme-changed', this.handleCustomThemeChanged);
        }
        this.cancelStage2Schedule();
    }
    cancelStage2Schedule () {
        if (this.stage2Raf1) {
            cancelAnimationFrame(this.stage2Raf1);
            this.stage2Raf1 = 0;
        }
        if (this.stage2Raf2) {
            cancelAnimationFrame(this.stage2Raf2);
            this.stage2Raf2 = 0;
        }
    }
    scheduleStage2Activate () {
        this.cancelStage2Schedule();
        if (typeof requestAnimationFrame !== 'function' || isUliReducedMotion()) {
            this.setState({stage2Active: true});
            return;
        }
        // Wait two animation frames so the initial frame (#22a630 + bar hidden below viewport)
        // is committed before transitioning background color and sliding the bar up.
        this.stage2Raf1 = requestAnimationFrame(() => {
            this.stage2Raf1 = 0;
            this.stage2Raf2 = requestAnimationFrame(() => {
                this.stage2Raf2 = 0;
                this.setState({stage2Active: true});
            });
        });
    }
    handleCustomThemeChanged () {
        this.setState({customTheme: getActiveCustomTheme()});
    }
    setBarProgress (percent, text) {
        const clamped = Math.max(0, Math.min(100, percent));
        const pct = `${clamped}%`;
        if (this.barInnerEl) {
            this.barInnerEl.style.width = pct;
        }
        if (this.bottomBarEl) {
            this.bottomBarEl.style.setProperty('--uli-progress', pct);
        }
        if (typeof text === 'string') {
            if (this.messageBaseEl) {
                this.messageBaseEl.textContent = text;
            }
            if (this.messageFillEl) {
                this.messageFillEl.textContent = text;
            }
        }
    }
    handleAssetProgress (finished, total) {
        if (this.ignoreProgress || !this.barInnerEl || !this.messageBaseEl) {
            return;
        }

        if (total === 0) {
            // Started loading a new project.
            const text = this.props.intl.formatMessage(messages.projectData);
            this.setBarProgress(0, text);
        } else {
            const pct = finished / total * 100;
            const message = this.props.isRemote ? messages.downloadingAssets : messages.loadingAssets;
            const text = this.props.intl.formatMessage(message, {
                complete: finished,
                total
            });
            this.setBarProgress(pct, text);
        }
    }
    handleProjectLoaded () {
        if (this.ignoreProgress || !this.barInnerEl || !this.messageBaseEl) {
            return;
        }

        this.ignoreProgress = true;
        this.setBarProgress(100);
        this.props.vm.runtime.resetProgress();
    }
    bottomBarRef (el) {
        this.bottomBarEl = el;
    }
    barInnerRef (barInner) {
        this.barInnerEl = barInner;
    }
    messageBaseRef (message) {
        this.messageBaseEl = message;
    }
    messageFillRef (message) {
        this.messageFillEl = message;
    }
    render () {
        const appearance = resolveLoaderThemeAppearance(this.props.theme, this.state.customTheme);
        const showThemeColor = this.props.bootTransition ? this.state.stage2Active : true;
        const backgroundColor = showThemeColor ? appearance.color : ULIBLOCK_DEFAULT_GREEN;
        const showRainbow = Boolean(appearance.rainbow && showThemeColor);
        const isLightBg = Boolean(showThemeColor && appearance.isLightBg);

        return (
            <div
                className={classNames(styles.background, {
                    [styles.fullscreen]: this.props.isFullScreen,
                    [styles.exiting]: this.props.isExiting,
                    [styles.stage2]: this.state.stage2Active,
                    [styles.lightBg]: isLightBg
                })}
                style={{backgroundColor}}
            >
                <div
                    className={classNames(styles.rainbowOverlay, {
                        [styles.rainbowVisible]: showRainbow
                    })}
                />

                <div className={styles.centerStage}>
                    <div className={styles.logoAnchor}>
                        <img
                            className={styles.logo}
                            src={uliblockLogo}
                            alt="UliBlock"
                            draggable={false}
                        />
                    </div>

                    <div className={styles.title}>
                        {mainMessages[this.props.messageId]}
                    </div>
                </div>

                <div
                    className={styles.bottomBar}
                    ref={this.bottomBarRef}
                >
                    <div
                        className={styles.barInner}
                        ref={this.barInnerRef}
                    />
                    <div
                        className={styles.barLabelBase}
                        ref={this.messageBaseRef}
                    />
                    <div
                        className={styles.barLabelFill}
                        ref={this.messageFillRef}
                    />
                </div>
            </div>
        );
    }
}

LoaderComponent.propTypes = {
    bootTransition: PropTypes.bool,
    intl: intlShape,
    isExiting: PropTypes.bool,
    isFullScreen: PropTypes.bool,
    isRemote: PropTypes.bool,
    messageId: PropTypes.string,
    theme: PropTypes.instanceOf(Theme),
    vm: PropTypes.shape({
        on: PropTypes.func,
        off: PropTypes.func,
        runtime: PropTypes.shape({
            totalAssetRequests: PropTypes.number,
            finishedAssetRequests: PropTypes.number,
            resetProgress: PropTypes.func,
            on: PropTypes.func,
            off: PropTypes.func
        })
    }),
    waitForBoot: PropTypes.bool
};
LoaderComponent.defaultProps = {
    bootTransition: false,
    isExiting: false,
    isFullScreen: false,
    messageId: 'gui.loader.headline',
    waitForBoot: false
};

const mapStateToProps = state => ({
    isRemote: getIsLoadingWithId(state.scratchGui.projectState.loadingState),
    theme: state.scratchGui && state.scratchGui.theme ? state.scratchGui.theme.theme : Theme.light,
    vm: state.scratchGui.vm
});

const mapDispatchToProps = () => ({});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(injectIntl(LoaderComponent));
