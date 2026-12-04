import PropTypes from 'prop-types';
import React from 'react';
import classNames from 'classnames';
import VM from 'scratch-vm';

import Box from '../box/box.jsx';
import {STAGE_DISPLAY_SIZES} from '../../lib/layout-constants.js';
import StageHeader from '../../containers/stage-header.jsx';
import Stage from '../../containers/stage.jsx';
import Loader from '../loader/loader.jsx';
import {
    captureFullscreenSnapshot,
    playFullscreenTransition
} from '../../lib/uli-fullscreen-transition.js';

import styles from './stage-wrapper.css';

const LOADER_EXIT_DURATION_MS = 480;

class StageWrapperComponent extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            loaderExiting: false
        };
        this.wrapperEl = null;
        this.loaderExitTimer = null;
        this.cancelFullscreenTransition = null;
        this.setWrapperRef = this.setWrapperRef.bind(this);
    }

    setWrapperRef (el) {
        this.wrapperEl = el;
    }

    getSnapshotBeforeUpdate (prevProps) {
        if (Boolean(prevProps.isFullScreen) !== Boolean(this.props.isFullScreen)) {
            return captureFullscreenSnapshot(this.wrapperEl, Boolean(prevProps.isFullScreen));
        }
        return null;
    }

    componentDidUpdate (
        prevProps,
        prevState, // eslint-disable-line no-unused-vars
        snapshot
    ) {
        if (this.props.loading && !prevProps.loading) {
            if (this.loaderExitTimer) {
                clearTimeout(this.loaderExitTimer);
                this.loaderExitTimer = null;
            }
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({loaderExiting: false});
        } else if (!this.props.loading && prevProps.loading) {
            // eslint-disable-next-line react/no-did-update-set-state
            this.setState({loaderExiting: true});
            if (this.loaderExitTimer) {
                clearTimeout(this.loaderExitTimer);
            }
            this.loaderExitTimer = setTimeout(() => {
                this.loaderExitTimer = null;
                this.setState({loaderExiting: false});
            }, LOADER_EXIT_DURATION_MS);
        }

        if (Boolean(prevProps.isFullScreen) !== Boolean(this.props.isFullScreen)) {
            if (this.cancelFullscreenTransition) {
                this.cancelFullscreenTransition();
                this.cancelFullscreenTransition = null;
            }
            if (snapshot && this.wrapperEl) {
                this.cancelFullscreenTransition = playFullscreenTransition(
                    this.wrapperEl,
                    snapshot,
                    Boolean(this.props.isFullScreen)
                );
            }
        }
    }

    componentWillUnmount () {
        if (this.loaderExitTimer) {
            clearTimeout(this.loaderExitTimer);
            this.loaderExitTimer = null;
        }
        if (this.cancelFullscreenTransition) {
            this.cancelFullscreenTransition();
            this.cancelFullscreenTransition = null;
        }
    }

    render () {
        const {
            isEmbedded,
            isFullScreen,
            isRtl,
            isRendererSupported,
            loading,
            stageSize,
            vm
        } = this.props;
        const showLoader = Boolean(loading || this.state.loaderExiting);

        return (
            <Box
                className={classNames(
                    styles.stageWrapper,
                    {
                        [styles.embedded]: isEmbedded,
                        [styles.fullScreen]: isFullScreen,
                        [styles.loading]: loading,
                        [styles.offsetControls]: !(isEmbedded || isFullScreen)
                    }
                )}
                componentRef={this.setWrapperRef}
                dir={isRtl ? 'rtl' : 'ltr'}
            >
                <Box className={styles.stageMenuWrapper}>
                    <StageHeader
                        stageSize={stageSize}
                        vm={vm}
                    />
                </Box>
                <Box className={styles.stageCanvasWrapper}>
                    {
                        isRendererSupported ?
                            <Stage
                                stageSize={stageSize}
                                vm={vm}
                            /> :
                            null
                    }
                </Box>
                {showLoader ? (
                    <Loader
                        isExiting={!loading && this.state.loaderExiting}
                        isFullScreen={isFullScreen}
                    />
                ) : null}
            </Box>
        );
    }
}

StageWrapperComponent.propTypes = {
    isEmbedded: PropTypes.bool,
    isFullScreen: PropTypes.bool,
    isRendererSupported: PropTypes.bool.isRequired,
    isRtl: PropTypes.bool.isRequired,
    loading: PropTypes.bool,
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

export default StageWrapperComponent;
