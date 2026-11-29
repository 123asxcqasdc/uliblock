import React from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import {FormattedMessage, defineMessages, injectIntl, intlShape} from 'react-intl';
import DragConstants from '../../lib/drag-constants';
import {ComingSoonTooltip} from '../coming-soon/coming-soon.jsx';
import SpriteSelectorItem from '../../containers/sprite-selector-item.jsx';
import styles from './backpack.css';

// TODO make sprite selector item not require onClick
const noop = () => {};

const dragTypeMap = { // Keys correspond with the backpack-server item types
    costume: DragConstants.BACKPACK_COSTUME,
    sound: DragConstants.BACKPACK_SOUND,
    script: DragConstants.BACKPACK_CODE,
    sprite: DragConstants.BACKPACK_SPRITE
};

const labelMap = defineMessages({
    costume: {
        id: 'gui.backpack.costumeLabel',
        defaultMessage: 'costume',
        description: 'Label for costume backpack item'
    },
    sound: {
        id: 'gui.backpack.soundLabel',
        defaultMessage: 'sound',
        description: 'Label for sound backpack item'
    },
    script: {
        id: 'gui.backpack.scriptLabel',
        defaultMessage: 'script',
        description: 'Label for script backpack item'
    },
    sprite: {
        id: 'gui.backpack.spriteLabel',
        defaultMessage: 'sprite',
        description: 'Label for sprite backpack item'
    }
});

const BACKPACK_CLOSE_DURATION_MS = 300;

const isReducedMotion = () => (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

class Backpack extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            shouldRenderList: Boolean(props.expanded),
            drawerPhase: props.expanded ? 'open' : 'closed'
        };
        this.rootEl = null;
        this.resizeObserver = null;
        this.resizeRaf = null;
        this.closeTimer = null;
        this.settleTimer = null;
        this.openRaf = null;
        this.setRootRef = this.setRootRef.bind(this);
        this.emitWindowResize = this.emitWindowResize.bind(this);
        this.handleTransitionEnd = this.handleTransitionEnd.bind(this);
    }

    componentDidMount () {
        if (typeof ResizeObserver === 'function' && this.rootEl) {
            this.resizeObserver = new ResizeObserver(() => {
                if (this.resizeRaf) return;
                this.resizeRaf = requestAnimationFrame(() => {
                    this.resizeRaf = null;
                    this.emitWindowResize();
                });
            });
            this.resizeObserver.observe(this.rootEl);
        }
    }

    componentDidUpdate (prevProps) {
        if (this.props.expanded === prevProps.expanded) return;

        if (this.closeTimer) {
            clearTimeout(this.closeTimer);
            this.closeTimer = null;
        }
        if (this.settleTimer) {
            clearTimeout(this.settleTimer);
            this.settleTimer = null;
        }
        if (this.openRaf) {
            cancelAnimationFrame(this.openRaf);
            this.openRaf = null;
        }

        if (this.props.expanded) {
            if (isReducedMotion()) {
                // eslint-disable-next-line react/no-did-update-set-state
                this.setState({
                    shouldRenderList: true,
                    drawerPhase: 'open'
                }, this.emitWindowResize);
                return;
            }
            if (!this.state.shouldRenderList) {
                // Mount collapsed first, then expand on the next animation frame
                // eslint-disable-next-line react/no-did-update-set-state
                this.setState({
                    shouldRenderList: true,
                    drawerPhase: 'collapsed'
                }, () => {
                    this.openRaf = requestAnimationFrame(() => {
                        this.openRaf = requestAnimationFrame(() => {
                            this.openRaf = null;
                            if (this.props.expanded) {
                                this.setState({drawerPhase: 'open'});
                            }
                        });
                    });
                });
            } else {
                // Re-opening mid-close transitions smoothly back to open
                // eslint-disable-next-line react/no-did-update-set-state
                this.setState({drawerPhase: 'open'});
            }
            this.settleTimer = setTimeout(() => {
                this.settleTimer = null;
                this.emitWindowResize();
            }, BACKPACK_CLOSE_DURATION_MS + 40);
        } else if (isReducedMotion()) {
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                shouldRenderList: false,
                drawerPhase: 'closed'
            }, this.emitWindowResize);
        } else {
            // Slide back down before unmounting
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({
                shouldRenderList: true,
                drawerPhase: 'closing'
            });
            this.closeTimer = setTimeout(() => {
                this.closeTimer = null;
                this.setState({
                    shouldRenderList: false,
                    drawerPhase: 'closed'
                }, this.emitWindowResize);
            }, BACKPACK_CLOSE_DURATION_MS);
            this.settleTimer = setTimeout(() => {
                this.settleTimer = null;
                this.emitWindowResize();
            }, BACKPACK_CLOSE_DURATION_MS + 40);
        }
    }

    componentWillUnmount () {
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
            this.resizeObserver = null;
        }
        if (this.resizeRaf) {
            cancelAnimationFrame(this.resizeRaf);
            this.resizeRaf = null;
        }
        if (this.closeTimer) {
            clearTimeout(this.closeTimer);
            this.closeTimer = null;
        }
        if (this.settleTimer) {
            clearTimeout(this.settleTimer);
            this.settleTimer = null;
        }
        if (this.openRaf) {
            cancelAnimationFrame(this.openRaf);
            this.openRaf = null;
        }
    }

    setRootRef (el) {
        this.rootEl = el;
    }

    emitWindowResize () {
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('resize'));
        }
    }

    handleTransitionEnd (e) {
        if (e.propertyName === 'height') {
            this.emitWindowResize();
        }
    }

    render () {
        const {
            blockDragOver,
            containerRef,
            contents,
            dragOver,
            error,
            expanded,
            intl,
            loading,
            showMore,
            onToggle,
            onDelete,
            onRename,
            onMouseEnter,
            onMouseLeave,
            onMore
        } = this.props;
        const {shouldRenderList, drawerPhase} = this.state;

        return (
            <div
                className={styles.backpackContainer}
                ref={this.setRootRef}
            >
                <div
                    className={classNames(styles.backpackHeader, {
                        [styles.expanded]: expanded
                    })}
                    onClick={onToggle}
                >
                    {onToggle ? (
                        <FormattedMessage
                            defaultMessage="Backpack"
                            description="Button to open the backpack"
                            id="gui.backpack.header"
                        />
                    ) : (
                        <ComingSoonTooltip
                            place="top"
                            tooltipId="backpack-tooltip"
                        >
                            <FormattedMessage
                                defaultMessage="Backpack"
                                description="Button to open the backpack"
                                id="gui.backpack.header"
                            />
                        </ComingSoonTooltip>
                    )}
                </div>
                {shouldRenderList ? (
                    <div
                        className={classNames(styles.backpackDrawer, {
                            [styles.isCollapsed]: drawerPhase === 'collapsed',
                            [styles.isClosing]: drawerPhase === 'closing'
                        })}
                        onTransitionEnd={this.handleTransitionEnd}
                    >
                        <div
                            className={classNames(styles.backpackList, {
                                [styles.dragOver]: dragOver || blockDragOver
                            })}
                            ref={containerRef}
                            onMouseEnter={onMouseEnter}
                            onMouseLeave={onMouseLeave}
                        >
                            {/* eslint-disable-next-line no-negated-condition */}
                            {error !== false ? (
                                <div className={styles.statusMessage}>
                                    <FormattedMessage
                                        defaultMessage="Error loading backpack"
                                        description="Error backpack message"
                                        id="gui.backpack.errorBackpack"
                                    />
                                    <div className={styles.errorMessage}>{error}</div>
                                </div>
                            ) : (
                                loading ? (
                                    <div className={styles.statusMessage}>
                                        <FormattedMessage
                                            defaultMessage="Loading..."
                                            description="Loading backpack message"
                                            id="gui.backpack.loadingBackpack"
                                        />
                                    </div>
                                ) : (
                                    contents.length > 0 ? (
                                        <div className={styles.backpackListInner}>
                                            {contents.map(item => (
                                                <SpriteSelectorItem
                                                    className={styles.backpackItem}
                                                    costumeURL={item.thumbnailUrl}
                                                    details={item.name}
                                                    dragPayload={item}
                                                    dragType={dragTypeMap[item.type]}
                                                    id={item.id}
                                                    key={item.id}
                                                    name={intl.formatMessage(labelMap[item.type])}
                                                    selected={false}
                                                    onClick={noop}
                                                    onDeleteButtonClick={onDelete}
                                                    // Currently, renaming sprites is not supported.
                                                    onRenameButtonClick={item.type === 'sprite' ? null : onRename}
                                                />
                                            ))}
                                            {showMore && (
                                                <button
                                                    className={styles.more}
                                                    onClick={onMore}
                                                >
                                                    <FormattedMessage
                                                        defaultMessage="More"
                                                        description="Load more from backpack"
                                                        id="gui.backpack.more"
                                                    />
                                                </button>
                                            )}
                                        </div>
                                    ) : (
                                        <div className={styles.statusMessage}>
                                            <FormattedMessage
                                                defaultMessage="Backpack is empty"
                                                description="Empty backpack message"
                                                id="gui.backpack.emptyBackpack"
                                            />
                                        </div>
                                    )
                                )
                            )}
                        </div>
                    </div>
                ) : null}
            </div>
        );
    }
}

Backpack.propTypes = {
    blockDragOver: PropTypes.bool,
    containerRef: PropTypes.func,
    contents: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        thumbnailUrl: PropTypes.string,
        type: PropTypes.string,
        name: PropTypes.string
    })),
    dragOver: PropTypes.bool,
    error: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]),
    expanded: PropTypes.bool,
    intl: intlShape,
    loading: PropTypes.bool,
    onDelete: PropTypes.func,
    onRename: PropTypes.func,
    onMore: PropTypes.func,
    onMouseEnter: PropTypes.func,
    onMouseLeave: PropTypes.func,
    onToggle: PropTypes.func,
    showMore: PropTypes.bool
};

Backpack.defaultProps = {
    blockDragOver: false,
    contents: [],
    dragOver: false,
    expanded: false,
    loading: false,
    showMore: false,
    onMore: null,
    onToggle: null
};

export default injectIntl(Backpack);
