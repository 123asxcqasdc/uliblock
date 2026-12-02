import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage} from 'react-intl';

import LanguageMenu from './language-menu.jsx';
import MenuBarMenu from './menu-bar-menu.jsx';
import {MenuSection} from '../menu/menu.jsx';
import MenuLabel from './tw-menu-label.jsx';
import TWAccentThemeMenu from './tw-theme-accent.jsx';
import UliThemeEditorMenuItem from './uli-theme-editor-menu-item.jsx';
import UliAnimationsMenuItem from './uli-animations-menu-item.jsx';
import TWGuiThemeMenu from './tw-theme-gui.jsx';
import TWBlocksThemeMenu from './tw-theme-blocks.jsx';
import TWDesktopSettings from './tw-desktop-settings.jsx';
import {MenuItem} from '../menu/menu.jsx';

import menuBarStyles from './menu-bar.css';
import styles from './settings-menu.css';

import dropdownCaret from './dropdown-caret.svg';
import settingsIcon from './icon--settings.svg';

const SettingsMenu = ({
    canChangeLanguage,
    canChangeTheme,
    isRtl,
    onClickABB,
    onClickDesktopSettings,
    onClickDevTools,
    onOpenCustomSettings,
    onRequestClose,
    onRequestOpen,
    settingsMenuOpen
}) => (
    <MenuLabel
        open={settingsMenuOpen}
        onOpen={onRequestOpen}
        onClose={onRequestClose}
    >
        <img
            src={settingsIcon}
            data-uli-icon="settings"
            draggable={false}
            width={20}
            height={20}
        />
        <span className={styles.dropdownLabel}>
            <FormattedMessage
                defaultMessage="Settings"
                description="Settings menu"
                id="gui.menuBar.settings"
            />
        </span>
        <img
            src={dropdownCaret}
            draggable={false}
            width={8}
            height={5}
        />
        <MenuBarMenu
            className={menuBarStyles.menuBarMenu}
            open={settingsMenuOpen}
            place={isRtl ? 'left' : 'right'}
        >
            <MenuSection>
                {canChangeLanguage && <LanguageMenu onRequestCloseSettings={onRequestClose} />}
                {canChangeTheme && (
                    <React.Fragment>
                        <TWGuiThemeMenu />
                        <TWBlocksThemeMenu
                            onOpenCustomSettings={onOpenCustomSettings}
                        />
                        <TWAccentThemeMenu />
                        <UliThemeEditorMenuItem />
                    </React.Fragment>
                )}
                <UliAnimationsMenuItem />
                {onClickDesktopSettings && <TWDesktopSettings onClick={onClickDesktopSettings} />}
                {onClickABB && (
                    <MenuItem onClick={onClickABB}>
                        <div className={styles.option}>
                            <span
                                aria-hidden="true"
                                style={{width: 24, textAlign: 'center', fontSize: 15}}
                            >
                                {'📡'}
                            </span>
                            <FormattedMessage
                                defaultMessage="Uli ABB (Bluetooth Bridge)"
                                description="Button in settings menu to open Uli ABB window"
                                id="uliblock.menuBar.abb"
                            />
                        </div>
                    </MenuItem>
                )}
                {onClickDevTools && (
                    <MenuItem onClick={onClickDevTools}>
                        <div className={styles.option}>
                            <span
                                aria-hidden="true"
                                style={{width: 24, textAlign: 'center', fontSize: 15}}
                            >
                                {'🛠️'}
                            </span>
                            <FormattedMessage
                                defaultMessage="Chrome DevTools (F12)"
                                description="Button in settings menu to open detached Chrome DevTools"
                                id="uliblock.menuBar.devTools"
                            />
                        </div>
                    </MenuItem>
                )}
            </MenuSection>
        </MenuBarMenu>
    </MenuLabel>
);

SettingsMenu.propTypes = {
    canChangeLanguage: PropTypes.bool,
    canChangeTheme: PropTypes.bool,
    isRtl: PropTypes.bool,
    onClickABB: PropTypes.func,
    onClickDesktopSettings: PropTypes.func,
    onClickDevTools: PropTypes.func,
    onOpenCustomSettings: PropTypes.func,
    onRequestClose: PropTypes.func,
    onRequestOpen: PropTypes.func,
    settingsMenuOpen: PropTypes.bool
};

export default SettingsMenu;
