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

import {STAGE_SIZE_MODES, FIXED_WIDTH, UNCONSTRAINED_NON_STAGE_WIDTH} from '../../lib/layout-constants';
import {resolveStageSize} from '../../lib/screen-utils';
import {Theme} from '../../lib/themes';
import {playEditorIntro, cancelEditorIntro} from '../../lib/uli-editor-intro';
import {setRightPaneCollapsed} from '../../reducers/stage-size';

import {isRendererSupported, isBrowserSupported} from '../../lib/tw-environment-support-prober';

import styles from './gui.css';
import addExtensionIcon from './icon--extensions.svg';
import expandPaneIcon from './icon--expand-pane.svg';
import codeIcon from '!../../lib/tw-recolor/build!./icon--code.svg';
import costumesIcon from '!../../lib/tw-recolor/build!./icon--costumes.svg';
import soundsIcon from '!../../lib/tw-recolor/build!./icon--sounds.svg';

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
const RIGHT_PANE_ANIM_SETTLE_MS = 330;

const isReducedMotion = () => (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

const emitWindowResize = () => {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('resize'));
    }
};

class GUIComponent extends React.Component {
    constructor (props) {
        super(props);
        const isBusy = Boolean(props.loading || props.isCreating);
        const initiallyCollapsed = Boolean(props.rightPaneCollapsed);
        this.state = {
            loaderExiting: false,
            activeLoaderMessageId: props.isCreating ? 'gui.loader.creating' : 'gui.loader.headline',
            rightPanePhase: initiallyCollapsed ? 'collapsed' : 'expanded',
            rightPaneWidthPx: initiallyCollapsed ? 0 : null,
            rightPaneInnerWidthPx: null
        };
        this.pageWrapperEl = null;
        this.editorWrapperEl = null;
        this.rightPaneEl = null;
        this.rightPaneInnerEl = null;
        this.loaderExitTimer = null;
        this.introRaf = null;
        this.introAnimations = [];
        this.hasPlayedInitialIntro = isBusy;
        this.rightPaneRaf = null;
        this.rightPaneRaf2 = null;
        this.rightPaneSettleTimer = null;
        this.editorResizeRaf = null;
        this.editorResizeObserver = null;
        this.rightPaneAnimActive = false;
        this.lastExpandedPadX = 16;
        this.setPageWrapperRef = this.setPageWrapperRef.bind(this);
        this.setEditorWrapperRef = this.setEditorWrapperRef.bind(this);
        this.setRightPaneRef = this.setRightPaneRef.bind(this);
        this.setRightPaneInnerRef = this.setRightPaneInnerRef.bind(this);
        this.handleRightPaneTransitionEnd = this.handleRightPaneTransitionEnd.bind(this);
    }

    componentDidMount () {
        const isBusy = Boolean(this.props.loading || this.props.isCreating);
        if (!isBusy && !this.props.isPlayerOnly && !this.props.children && !this.hasPlayedInitialIntro) {
            this.hasPlayedInitialIntro = true;
            this.scheduleEditorIntro();
        }
        if (typeof ResizeObserver === 'function' && this.editorWrapperEl) {
            this.editorResizeObserver = new ResizeObserver(() => {
                if (!this.rightPaneAnimActive) return;
                if (this.editorResizeRaf) return;
                this.editorResizeRaf = requestAnimationFrame(() => {
                    this.editorResizeRaf = null;
                    emitWindowResize();
                });
            });
            this.editorResizeObserver.observe(this.editorWrapperEl);
        }
    }

    componentDidUpdate (prevProps) {
        const wasBusy = Boolean(prevProps.loading || prevProps.isCreating);
        const isBusy = Boolean(this.props.loading || this.props.isCreating);

        if (isBusy && !wasBusy) {
            if (this.loaderExitTimer) {
                clearTimeout(this.loaderExitTimer);
                this.loaderExitTimer = null;
            }
            if (this.introRaf) {
                cancelAnimationFrame(this.introRaf);
                this.introRaf = null;
            }
            cancelEditorIntro(this.introAnimations);
            this.introAnimations = [];
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                loaderExiting: false,
                activeLoaderMessageId: this.props.isCreating ? 'gui.loader.creating' : 'gui.loader.headline'
            });
        } else if (isBusy && prevProps.isCreating !== this.props.isCreating) {
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                activeLoaderMessageId: this.props.isCreating ? 'gui.loader.creating' : 'gui.loader.headline'
            });
        } else if (wasBusy && !isBusy) {
            const msgId = prevProps.isCreating ? 'gui.loader.creating' : 'gui.loader.headline';
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                loaderExiting: true,
                activeLoaderMessageId: msgId
            });
            if (this.loaderExitTimer) {
                clearTimeout(this.loaderExitTimer);
            }
            this.loaderExitTimer = setTimeout(() => {
                this.loaderExitTimer = null;
                this.setState({loaderExiting: false});
            }, LOADER_EXIT_DURATION_MS);

            if (!this.props.isPlayerOnly && !this.props.children) {
                this.scheduleEditorIntro();
            }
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
        if (this.loaderExitTimer) {
            clearTimeout(this.loaderExitTimer);
            this.loaderExitTimer = null;
        }
        if (this.introRaf) {
            cancelAnimationFrame(this.introRaf);
            this.introRaf = null;
        }
        this.clearRightPaneTimers();
        if (this.editorResizeRaf) {
            cancelAnimationFrame(this.editorResizeRaf);
            this.editorResizeRaf = null;
        }
        if (this.editorResizeObserver) {
            this.editorResizeObserver.disconnect();
            this.editorResizeObserver = null;
        }
        cancelEditorIntro(this.introAnimations);
        this.introAnimations = [];
    }

    clearRightPaneTimers () {
        if (this.rightPaneRaf) {
            cancelAnimationFrame(this.rightPaneRaf);
            this.rightPaneRaf = null;
        }
        if (this.rightPaneRaf2) {
            cancelAnimationFrame(this.rightPaneRaf2);
            this.rightPaneRaf2 = null;
        }
        if (this.rightPaneSettleTimer) {
            clearTimeout(this.rightPaneSettleTimer);
            this.rightPaneSettleTimer = null;
        }
    }

    finalizeRightPanePhase () {
        if (this.rightPaneSettleTimer) {
            clearTimeout(this.rightPaneSettleTimer);
            this.rightPaneSettleTimer = null;
        }
        this.rightPaneAnimActive = false;
        if (this.state.rightPanePhase === 'collapsing' || this.state.rightPanePhase === 'collapsing-start') {
            this.setState({
                rightPanePhase: 'collapsed',
                rightPaneWidthPx: 0,
                rightPaneInnerWidthPx: null
            }, emitWindowResize);
        } else if (this.state.rightPanePhase === 'expanding' || this.state.rightPanePhase === 'expanding-start') {
            this.setState({
                rightPanePhase: 'expanded',
                rightPaneWidthPx: null,
                rightPaneInnerWidthPx: null
            }, emitWindowResize);
        }
    }

    startRightPaneCollapse () {
        this.clearRightPaneTimers();
        if (isReducedMotion() || !this.rightPaneEl || typeof requestAnimationFrame !== 'function') {
            this.rightPaneAnimActive = false;
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                rightPanePhase: 'collapsed',
                rightPaneWidthPx: 0,
                rightPaneInnerWidthPx: null
            }, emitWindowResize);
            return;
        }

        const rect = this.rightPaneEl.getBoundingClientRect();
        const innerRect = this.rightPaneInnerEl ? this.rightPaneInnerEl.getBoundingClientRect() : rect;
        const width = Math.max(0, Math.round(rect.width));
        const innerWidth = Math.max(0, Math.round(innerRect.width));
        if (width >= innerWidth && width > 0) {
            this.lastExpandedPadX = width - innerWidth;
        }
        this.rightPaneAnimActive = true;
        // eslint-disable-next-line react/no-did-update-set-state
        this.setState({
            rightPanePhase: 'collapsing-start',
            rightPaneWidthPx: width,
            rightPaneInnerWidthPx: innerWidth
        });

        this.rightPaneRaf = requestAnimationFrame(() => {
            this.rightPaneRaf = null;
            this.rightPaneRaf2 = requestAnimationFrame(() => {
                this.rightPaneRaf2 = null;
                this.setState({
                    rightPanePhase: 'collapsing',
                    rightPaneWidthPx: 0,
                    rightPaneInnerWidthPx: innerWidth
                });
                this.rightPaneSettleTimer = setTimeout(() => {
                    this.finalizeRightPanePhase();
                }, RIGHT_PANE_ANIM_SETTLE_MS);
            });
        });
    }

    startRightPaneExpand () {
        this.clearRightPaneTimers();
        if (isReducedMotion() || !this.rightPaneEl || typeof requestAnimationFrame !== 'function') {
            this.rightPaneAnimActive = false;
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                rightPanePhase: 'expanded',
                rightPaneWidthPx: null,
                rightPaneInnerWidthPx: null
            }, emitWindowResize);
            return;
        }

        const currentWidth = Math.max(0, Math.round(this.rightPaneEl.getBoundingClientRect().width));
        this.rightPaneAnimActive = true;
        // eslint-disable-next-line react/no-did-update-set-state
        this.setState({
            rightPanePhase: 'expanding-start',
            rightPaneWidthPx: currentWidth,
            rightPaneInnerWidthPx: null
        });

        this.rightPaneRaf = requestAnimationFrame(() => {
            this.rightPaneRaf = null;
            const innerWidth = this.rightPaneInnerEl ?
                Math.max(240, Math.round(this.rightPaneInnerEl.getBoundingClientRect().width)) :
                408;
            const padX = Number.isFinite(this.lastExpandedPadX) ? this.lastExpandedPadX : 16;
            const targetWidth = innerWidth + padX;
            this.setState({
                rightPanePhase: 'expanding',
                rightPaneWidthPx: targetWidth,
                rightPaneInnerWidthPx: innerWidth
            });
            this.rightPaneSettleTimer = setTimeout(() => {
                this.finalizeRightPanePhase();
            }, RIGHT_PANE_ANIM_SETTLE_MS);
        });
    }

    handleRightPaneTransitionEnd (event) {
        if (event.target === this.rightPaneEl && event.propertyName === 'width') {
            if (this.state.rightPanePhase === 'collapsing' || this.state.rightPanePhase === 'expanding') {
                this.finalizeRightPanePhase();
            }
        }
    }

    setPageWrapperRef (el) {
        this.pageWrapperEl = el;
    }

    setEditorWrapperRef (el) {
        this.editorWrapperEl = el;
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
            vm,
            ...componentProps
        } = omit(props, 'dispatch');
        if (children) {
            return <Box {...componentProps}>{children}</Box>;
        }

        const isLoaderShown = Boolean(loading || isCreating || this.state.loaderExiting);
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
                    className={styles.pageWrapper}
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
                            isExiting={!loading && !isCreating && this.state.loaderExiting}
                            isFullScreen
                            messageId={loaderMessageId}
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
                        <Box
                            className={styles.editorWrapper}
                            componentRef={this.setEditorWrapperRef}
                        >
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
                            </Tabs>
                            {backpackVisible ? (
                                <Backpack host={backpackHost} />
                            ) : null}
                        </Box>

                        {(() => {
                            const phase = this.state.rightPanePhase;
                            const isAnimating = phase !== 'expanded';
                            const isCollapsedVisual = (
                                phase === 'collapsing' ||
                                phase === 'collapsed' ||
                                phase === 'expanding-start'
                            );
                            const isHiddenVisual = phase === 'collapsed';
                            const wrapperStyle = this.state.rightPaneWidthPx === null ?
                                undefined :
                                {width: `${this.state.rightPaneWidthPx}px`};
                            let innerStyle;
                            if (phase === 'expanding-start') {
                                innerStyle = {width: 'max-content', flexShrink: 0};
                            } else if (this.state.rightPaneInnerWidthPx !== null) {
                                innerStyle = {
                                    width: `${this.state.rightPaneInnerWidthPx}px`,
                                    flexShrink: 0
                                };
                            }
                            return (
                                <Box
                                    aria-hidden={isHiddenVisual || undefined}
                                    className={classNames(
                                        styles.stageAndTargetWrapper,
                                        styles[stageSize],
                                        {
                                            [styles.stageAndTargetAnimating]: isAnimating,
                                            [styles.stageAndTargetCollapsed]: isCollapsedVisual,
                                            [styles.stageAndTargetHidden]: isHiddenVisual
                                        }
                                    )}
                                    componentRef={this.setRightPaneRef}
                                    style={wrapperStyle}
                                    onTransitionEnd={this.handleRightPaneTransitionEnd}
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
