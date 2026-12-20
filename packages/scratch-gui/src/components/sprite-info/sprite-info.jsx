import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import Box from '../box/box.jsx';
import Label from '../forms/label.jsx';
import Input from '../forms/input.jsx';
import BufferedInputHOC from '../forms/buffered-input-hoc.jsx';
import DirectionPicker from '../../containers/direction-picker.jsx';

import {injectIntl, intlShape, defineMessages, FormattedMessage} from 'react-intl';

import {STAGE_DISPLAY_SIZES} from '../../lib/layout-constants.js';
import {isWideLocale} from '../../lib/locale-utils.js';
import {isUliReducedMotion} from '../../lib/uli-animations.js';

import styles from './sprite-info.css';

import xIcon from './icon--x.svg';
import yIcon from './icon--y.svg';
import showIcon from '!!../../lib/tw-recolor/build!./icon--show.svg';
import hideIcon from '!!../../lib/tw-recolor/build!./icon--hide.svg';
import draggableOnIcon from '!!../../lib/tw-recolor/build!./icon--draggable-on.svg';
import draggableOffIcon from '!!../../lib/tw-recolor/build!./icon--draggable-off.svg';
import TWRenderRecoloredImage from '../../lib/tw-recolor/render.jsx';

const BufferedInput = BufferedInputHOC(Input);

const messages = defineMessages({
    spritePlaceholder: {
        id: 'gui.SpriteInfo.spritePlaceholder',
        defaultMessage: 'Name',
        description: 'Placeholder text for sprite name'
    },
    showSpriteAction: {
        id: 'gui.SpriteInfo.showSpriteAction',
        defaultMessage: 'Show sprite',
        description: 'Tooltip for show sprite button'
    },
    hideSpriteAction: {
        id: 'gui.SpriteInfo.hideSpriteAction',
        defaultMessage: 'Hide sprite',
        description: 'Tooltip for hide sprite button'
    },
    draggableSpriteAction: {
        id: 'gui.SpriteInfo.draggableSpriteAction',
        defaultMessage: 'Make sprite draggable',
        description: 'Tooltip for make sprite draggable button'
    },
    notDraggableSpriteAction: {
        id: 'gui.SpriteInfo.notDraggableSpriteAction',
        defaultMessage: 'Make sprite not draggable',
        description: 'Tooltip for make sprite not draggable button'
    }
});

class SpriteInfo extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            visibilityPulse: null,
            visibilityPulseKey: 0,
            draggablePulse: null,
            draggablePulseKey: 0
        };
        this.pulseTimer = null;
        this.draggablePulseTimer = null;
        this.handleClickShow = this.handleClickShow.bind(this);
        this.handleClickHide = this.handleClickHide.bind(this);
        this.handleClickDraggableOn = this.handleClickDraggableOn.bind(this);
        this.handleClickDraggableOff = this.handleClickDraggableOff.bind(this);
    }
    componentWillUnmount () {
        if (this.pulseTimer) {
            clearTimeout(this.pulseTimer);
            this.pulseTimer = null;
        }
        if (this.draggablePulseTimer) {
            clearTimeout(this.draggablePulseTimer);
            this.draggablePulseTimer = null;
        }
    }
    shouldComponentUpdate (nextProps, nextState) {
        return (
            this.props.rotationStyle !== nextProps.rotationStyle ||
            this.props.disabled !== nextProps.disabled ||
            this.props.draggable !== nextProps.draggable ||
            this.props.name !== nextProps.name ||
            this.props.stageSize !== nextProps.stageSize ||
            this.props.visible !== nextProps.visible ||
            this.state.visibilityPulse !== nextState.visibilityPulse ||
            this.state.visibilityPulseKey !== nextState.visibilityPulseKey ||
            this.state.draggablePulse !== nextState.draggablePulse ||
            this.state.draggablePulseKey !== nextState.draggablePulseKey ||
            // Only update these if rounded value has changed
            Math.round(this.props.direction) !== Math.round(nextProps.direction) ||
            Math.round(this.props.size) !== Math.round(nextProps.size) ||
            Math.round(this.props.x) !== Math.round(nextProps.x) ||
            Math.round(this.props.y) !== Math.round(nextProps.y)
        );
    }
    triggerVisibilityPulse (kind) {
        if (this.pulseTimer) {
            clearTimeout(this.pulseTimer);
            this.pulseTimer = null;
        }
        if (isUliReducedMotion()) {
            this.setState({visibilityPulse: null});
            return;
        }
        this.setState(prev => ({
            visibilityPulse: kind,
            visibilityPulseKey: prev.visibilityPulseKey + 1
        }));
        this.pulseTimer = setTimeout(() => {
            this.pulseTimer = null;
            this.setState({visibilityPulse: null});
        }, 300);
    }
    triggerDraggablePulse (kind) {
        if (this.draggablePulseTimer) {
            clearTimeout(this.draggablePulseTimer);
            this.draggablePulseTimer = null;
        }
        if (isUliReducedMotion()) {
            this.setState({draggablePulse: null});
            return;
        }
        this.setState(prev => ({
            draggablePulse: kind,
            draggablePulseKey: prev.draggablePulseKey + 1
        }));
        this.draggablePulseTimer = setTimeout(() => {
            this.draggablePulseTimer = null;
            this.setState({draggablePulse: null});
        }, 300);
    }
    handleClickShow (e) {
        this.triggerVisibilityPulse('show');
        if (this.props.onClickVisible) {
            this.props.onClickVisible(e);
        }
    }
    handleClickHide (e) {
        this.triggerVisibilityPulse('hide');
        if (this.props.onClickNotVisible) {
            this.props.onClickNotVisible(e);
        }
    }
    handleClickDraggableOn (e) {
        this.triggerDraggablePulse('on');
        if (this.props.onClickDraggable) {
            this.props.onClickDraggable(e);
        }
    }
    handleClickDraggableOff (e) {
        this.triggerDraggablePulse('off');
        if (this.props.onClickNotDraggable) {
            this.props.onClickNotDraggable(e);
        }
    }
    render () {
        const {
            stageSize
        } = this.props;

        const sprite = (
            <FormattedMessage
                defaultMessage="Sprite"
                description="Sprite info label"
                id="gui.SpriteInfo.sprite"
            />
        );
        const showLabel = (
            <FormattedMessage
                defaultMessage="Show"
                description="Sprite info show label"
                id="gui.SpriteInfo.show"
            />
        );
        const draggableLabel = (
            <FormattedMessage
                defaultMessage="Draggable"
                description="Sprite info draggable label"
                id="gui.SpriteInfo.draggable"
            />
        );
        const sizeLabel = (
            <FormattedMessage
                defaultMessage="Size"
                description="Sprite info size label"
                id="gui.SpriteInfo.size"
            />
        );

        const labelAbove = isWideLocale(this.props.intl.locale);
        const rowSecondaryLabelAbove = true;

        const spriteNameInput = (
            <BufferedInput
                className={classNames(
                    styles.spriteInput,
                    {
                        [styles.columnInput]: labelAbove
                    }
                )}
                disabled={this.props.disabled}
                placeholder={this.props.intl.formatMessage(messages.spritePlaceholder)}
                tabIndex="0"
                type="text"
                value={this.props.disabled ? '' : this.props.name}
                onSubmit={this.props.onChangeName}
            />
        );

        const xPosition = (
            <div className={styles.group}>
                {
                    (stageSize === STAGE_DISPLAY_SIZES.full || stageSize === STAGE_DISPLAY_SIZES.large) ?
                        <div className={styles.iconWrapper}>
                            <img
                                aria-hidden="true"
                                className={classNames(styles.xIcon, styles.icon)}
                                src={xIcon}
                                draggable={false}
                            />
                        </div> :
                        null
                }
                <Label text="x">
                    <BufferedInput
                        small
                        disabled={this.props.disabled}
                        placeholder="x"
                        tabIndex="0"
                        type="number"
                        value={this.props.disabled ? '' : Math.round(this.props.x)}
                        onSubmit={this.props.onChangeX}
                    />
                </Label>
            </div>
        );

        const yPosition = (
            <div className={styles.group}>
                {
                    (stageSize === STAGE_DISPLAY_SIZES.full || stageSize === STAGE_DISPLAY_SIZES.large) ?
                        <div className={styles.iconWrapper}>
                            <img
                                aria-hidden="true"
                                className={classNames(styles.yIcon, styles.icon)}
                                src={yIcon}
                                draggable={false}
                            />
                        </div> :
                        null
                }
                <Label text="y">
                    <BufferedInput
                        small
                        disabled={this.props.disabled}
                        placeholder="y"
                        tabIndex="0"
                        type="number"
                        value={this.props.disabled ? '' : Math.round(this.props.y)}
                        onSubmit={this.props.onChangeY}
                    />
                </Label>
            </div>
        );

        if (stageSize === STAGE_DISPLAY_SIZES.small) {
            return (
                <Box className={styles.spriteInfo}>
                    <div className={classNames(styles.row, styles.rowPrimary)}>
                        <div className={styles.group}>
                            {spriteNameInput}
                        </div>
                    </div>
                    <div className={classNames(styles.row, styles.rowSecondary)}>
                        {xPosition}
                        {yPosition}
                    </div>
                </Box>
            );
        }

        return (
            <Box className={styles.spriteInfo}>
                <div className={classNames(styles.row, styles.rowPrimary)}>
                    <div className={styles.group}>
                        <Label
                            above={labelAbove}
                            text={sprite}
                        >
                            {spriteNameInput}
                        </Label>
                    </div>
                    {xPosition}
                    {yPosition}
                </div>
                <div className={classNames(styles.row, styles.rowSecondary)}>
                    <div className={rowSecondaryLabelAbove ? styles.column : styles.group}>
                        {
                            stageSize === STAGE_DISPLAY_SIZES.full || stageSize === STAGE_DISPLAY_SIZES.large ?
                                <Label
                                    secondary
                                    text={showLabel}
                                /> :
                                null
                        }
                        <div
                            className={classNames(
                                styles.visibilityToggle,
                                {
                                    [styles.visibilityDisabled]: this.props.disabled,
                                    [styles.visibilityHiddenSelected]: !this.props.visible && !this.props.disabled
                                }
                            )}
                        >
                            <span
                                aria-hidden="true"
                                className={styles.visibilitySlider}
                            />
                            <button
                                aria-label={this.props.intl.formatMessage(messages.showSpriteAction)}
                                aria-pressed={this.props.visible && !this.props.disabled}
                                className={styles.visibilityButton}
                                disabled={this.props.disabled}
                                title={this.props.intl.formatMessage(messages.showSpriteAction)}
                                type="button"
                                onClick={this.handleClickShow}
                            >
                                <span
                                    key={this.state.visibilityPulse === 'show' ?
                                        `show-${this.state.visibilityPulseKey}` :
                                        'show-idle'}
                                    className={classNames(
                                        styles.visibilityIconWrap,
                                        {
                                            [styles.visibilityIconShowPulse]: this.state.visibilityPulse === 'show'
                                        }
                                    )}
                                >
                                    <TWRenderRecoloredImage
                                        aria-hidden="true"
                                        draggable={false}
                                        src={showIcon}
                                    />
                                </span>
                            </button>
                            <button
                                aria-label={this.props.intl.formatMessage(messages.hideSpriteAction)}
                                aria-pressed={!this.props.visible && !this.props.disabled}
                                className={styles.visibilityButton}
                                disabled={this.props.disabled}
                                title={this.props.intl.formatMessage(messages.hideSpriteAction)}
                                type="button"
                                onClick={this.handleClickHide}
                            >
                                <span
                                    key={this.state.visibilityPulse === 'hide' ?
                                        `hide-${this.state.visibilityPulseKey}` :
                                        'hide-idle'}
                                    className={classNames(
                                        styles.visibilityIconWrap,
                                        {
                                            [styles.visibilityIconHidePulse]: this.state.visibilityPulse === 'hide'
                                        }
                                    )}
                                >
                                    <TWRenderRecoloredImage
                                        aria-hidden="true"
                                        draggable={false}
                                        src={hideIcon}
                                    />
                                </span>
                            </button>
                        </div>
                    </div>
                    <div className={rowSecondaryLabelAbove ? styles.column : styles.group}>
                        {
                            stageSize === STAGE_DISPLAY_SIZES.full || stageSize === STAGE_DISPLAY_SIZES.large ?
                                <Label
                                    secondary
                                    text={draggableLabel}
                                /> :
                                null
                        }
                        <div
                            className={classNames(
                                styles.visibilityToggle,
                                {
                                    [styles.visibilityDisabled]: this.props.disabled,
                                    [styles.visibilityHiddenSelected]: !this.props.draggable && !this.props.disabled
                                }
                            )}
                        >
                            <span
                                aria-hidden="true"
                                className={styles.visibilitySlider}
                            />
                            <button
                                aria-label={this.props.intl.formatMessage(messages.draggableSpriteAction)}
                                aria-pressed={Boolean(this.props.draggable) && !this.props.disabled}
                                className={styles.visibilityButton}
                                disabled={this.props.disabled}
                                title={this.props.intl.formatMessage(messages.draggableSpriteAction)}
                                type="button"
                                onClick={this.handleClickDraggableOn}
                            >
                                <span
                                    key={this.state.draggablePulse === 'on' ?
                                        `drag-on-${this.state.draggablePulseKey}` :
                                        'drag-on-idle'}
                                    className={classNames(
                                        styles.visibilityIconWrap,
                                        {
                                            [styles.draggableIconOnPulse]: this.state.draggablePulse === 'on'
                                        }
                                    )}
                                >
                                    <TWRenderRecoloredImage
                                        aria-hidden="true"
                                        draggable={false}
                                        src={draggableOnIcon}
                                    />
                                </span>
                            </button>
                            <button
                                aria-label={this.props.intl.formatMessage(messages.notDraggableSpriteAction)}
                                aria-pressed={!this.props.draggable && !this.props.disabled}
                                className={styles.visibilityButton}
                                disabled={this.props.disabled}
                                title={this.props.intl.formatMessage(messages.notDraggableSpriteAction)}
                                type="button"
                                onClick={this.handleClickDraggableOff}
                            >
                                <span
                                    key={this.state.draggablePulse === 'off' ?
                                        `drag-off-${this.state.draggablePulseKey}` :
                                        'drag-off-idle'}
                                    className={classNames(
                                        styles.visibilityIconWrap,
                                        {
                                            [styles.draggableIconOffPulse]: this.state.draggablePulse === 'off'
                                        }
                                    )}
                                >
                                    <TWRenderRecoloredImage
                                        aria-hidden="true"
                                        draggable={false}
                                        src={draggableOffIcon}
                                    />
                                </span>
                            </button>
                        </div>
                    </div>
                    <div className={classNames(styles.group, styles.largerInput)}>
                        <Label
                            secondary
                            above={rowSecondaryLabelAbove}
                            text={sizeLabel}
                        >
                            <BufferedInput
                                small
                                disabled={this.props.disabled}
                                label={sizeLabel}
                                tabIndex="0"
                                type="number"
                                value={this.props.disabled ? '' : Math.round(this.props.size)}
                                onSubmit={this.props.onChangeSize}
                            />
                        </Label>
                    </div>
                    <div className={classNames(styles.group, styles.largerInput)}>
                        <DirectionPicker
                            direction={Math.round(this.props.direction)}
                            disabled={this.props.disabled}
                            labelAbove={rowSecondaryLabelAbove}
                            rotationStyle={this.props.rotationStyle}
                            onChangeDirection={this.props.onChangeDirection}
                            onChangeRotationStyle={this.props.onChangeRotationStyle}
                        />
                    </div>
                </div>
            </Box>
        );
    }
}

SpriteInfo.propTypes = {
    direction: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.number
    ]),
    disabled: PropTypes.bool,
    draggable: PropTypes.bool,
    intl: intlShape,
    name: PropTypes.string,
    onChangeDirection: PropTypes.func,
    onChangeName: PropTypes.func,
    onChangeRotationStyle: PropTypes.func,
    onChangeSize: PropTypes.func,
    onChangeX: PropTypes.func,
    onChangeY: PropTypes.func,
    onClickDraggable: PropTypes.func,
    onClickNotDraggable: PropTypes.func,
    onClickNotVisible: PropTypes.func,
    onClickVisible: PropTypes.func,
    rotationStyle: PropTypes.string,
    size: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.number
    ]),
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired,
    visible: PropTypes.bool,
    x: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.number
    ]),
    y: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.number
    ])
};

export default injectIntl(SpriteInfo);
