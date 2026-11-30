import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';
import {MenuItem} from '../menu/menu.jsx';
import check from './check.svg';
import styles from './settings-menu.css';
import {
    areUliAnimationsDisabled,
    setUliAnimationsDisabled,
    subscribeUliAnimationsChanged
} from '../../lib/uli-animations.js';

class UliAnimationsMenuItem extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            disabled: areUliAnimationsDisabled()
        };
        this.unsubscribe = null;
        this.handleToggle = this.handleToggle.bind(this);
    }

    componentDidMount () {
        this.unsubscribe = subscribeUliAnimationsChanged(disabled => {
            this.setState({disabled});
        });
    }

    componentWillUnmount () {
        if (this.unsubscribe) {
            this.unsubscribe();
            this.unsubscribe = null;
        }
    }

    handleToggle () {
        const next = !this.state.disabled;
        setUliAnimationsDisabled(next);
        this.setState({disabled: next});
    }

    render () {
        const {isRu} = this.props;
        const {disabled} = this.state;
        return (
            <MenuItem onClick={this.handleToggle}>
                <div className={styles.option}>
                    <img
                        className={classNames(styles.check, {
                            [styles.selected]: disabled
                        })}
                        src={check}
                        width={15}
                        height={12}
                        draggable={false}
                        alt=""
                    />
                    <span>{isRu ? 'Отключить анимации UliBlock' : 'Disable UliBlock animations'}</span>
                </div>
            </MenuItem>
        );
    }
}

UliAnimationsMenuItem.propTypes = {
    isRu: PropTypes.bool
};

const mapStateToProps = state => ({
    isRu: Boolean(state.locales.locale && state.locales.locale.toLowerCase().startsWith('ru'))
});

export default connect(mapStateToProps)(UliAnimationsMenuItem);
