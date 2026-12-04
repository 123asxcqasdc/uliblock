import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage} from 'react-intl';
import {connect} from 'react-redux';

import {MenuItem} from '../menu/menu.jsx';
import {GUI_DARK, GUI_LIGHT, Theme} from '../../lib/themes/index.js';
import {closeSettingsMenu} from '../../reducers/menus.js';
import {setTheme} from '../../reducers/theme.js';
import {persistTheme} from '../../lib/themes/themePersistance.js';
import {getActiveCustomTheme} from '../../lib/themes/uli-custom-themes.js';
import lightModeIcon from './tw-sun.svg';
import darkModeIcon from './tw-moon.svg';
import styles from './settings-menu.css';

class GuiThemeMenu extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            activeCustomTheme: getActiveCustomTheme()
        };
        this.handleCustomThemeChanged = this.handleCustomThemeChanged.bind(this);
    }

    componentDidMount () {
        if (typeof window !== 'undefined') {
            window.addEventListener('uliblock:custom-theme-changed', this.handleCustomThemeChanged);
        }
    }

    componentWillUnmount () {
        if (typeof window !== 'undefined') {
            window.removeEventListener('uliblock:custom-theme-changed', this.handleCustomThemeChanged);
        }
    }

    handleCustomThemeChanged () {
        this.setState({
            activeCustomTheme: getActiveCustomTheme()
        });
    }

    render () {
        const {locale, onChangeTheme, theme} = this.props;
        const {activeCustomTheme} = this.state;
        const isLockedByCustomTheme = Boolean(activeCustomTheme);
        const isDark = isLockedByCustomTheme ? Boolean(activeCustomTheme.darkMode) : theme.gui === GUI_DARK;
        const isRu = Boolean(locale && locale.toLowerCase().startsWith('ru'));

        const lockSuffix = isLockedByCustomTheme ?
            (isRu ? ' (из темы)' : ' (set by theme)') :
            '';
        const lockTooltip = isLockedByCustomTheme ? (
            isRu ?
                'Тёмный режим задаётся выбранной кастомной темой и не может быть изменён вручную' :
                'Light/dark mode is controlled by the active custom theme and cannot be toggled manually'
        ) : undefined;

        return (
            <MenuItem>
                <div
                    className={classNames(styles.option, {
                        [styles.optionDisabled]: isLockedByCustomTheme
                    })}
                    title={lockTooltip}
                    aria-disabled={isLockedByCustomTheme ? 'true' : undefined}
                    // eslint-disable-next-line react/jsx-no-bind
                    onClick={e => {
                        if (isLockedByCustomTheme) {
                            e.stopPropagation();
                            return;
                        }
                        onChangeTheme(theme.set('gui', isDark ? GUI_LIGHT : GUI_DARK));
                    }}
                >
                    <img
                        src={isDark ? lightModeIcon : darkModeIcon}
                        draggable={false}
                        width={24}
                        height={24}
                    />
                    <span className={styles.submenuLabel}>
                        {isLockedByCustomTheme ? (
                            isDark ? (
                                isRu ? `Тёмный режим${lockSuffix}` : `Dark Mode${lockSuffix}`
                            ) : (
                                isRu ? `Светлый режим${lockSuffix}` : `Light Mode${lockSuffix}`
                            )
                        ) : (
                            isDark ? (
                                <FormattedMessage
                                    defaultMessage="Switch To Light Mode"
                                    description="Menu item to change color scheme to light (it is currently dark)"
                                    id="tw.darkMode"
                                />
                            ) : (
                                <FormattedMessage
                                    defaultMessage="Switch To Dark Mode"
                                    description="Menu item to change color scheme to dark (it is currently light)"
                                    id="tw.lightMode"
                                />
                            )
                        )}
                    </span>
                </div>
            </MenuItem>
        );
    }
}

GuiThemeMenu.propTypes = {
    locale: PropTypes.string,
    onChangeTheme: PropTypes.func,
    theme: PropTypes.instanceOf(Theme)
};

const mapStateToProps = state => ({
    locale: state.locales.locale,
    theme: state.scratchGui.theme.theme
});

const mapDispatchToProps = dispatch => ({
    onChangeTheme: theme => {
        dispatch(setTheme(theme));
        dispatch(closeSettingsMenu());
        persistTheme(theme);
    }
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(GuiThemeMenu);
