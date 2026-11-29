import React from 'react';
import PropTypes from 'prop-types';
import {defineMessages, FormattedMessage, injectIntl, intlShape} from 'react-intl';
import Modal from '../../containers/modal.jsx';
import styles from './sound-editor.css';

const SAMPLE_RATES = [
    3000, 4000, 8000, 11025, 16000, 22050, 32000, 44100,
    48000, 88200, 96000, 176400, 192000, 352800, 384000
];

const messages = defineMessages({
    title: {
        id: 'pm.soundEditor.formatModal.title',
        defaultMessage: 'Format Sound',
        description: 'Title of the Format Sound modal'
    }
});

class SoundFormatModal extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            sampleRate: props.sampleRate || 48000,
            forceWholeSound: false
        };

        this.handleRateChange = this.handleRateChange.bind(this);
        this.handleApply = this.handleApply.bind(this);
    }

    handleRateChange (e) {
        const rate = Number(e.target.value);
        if (Number.isFinite(rate) && rate > 0) {
            this.setState({sampleRate: rate});
        }
    }

    handleApply (e) {
        e.preventDefault();
        const edits = {sampleRate: this.state.sampleRate};
        if (this.state.forceWholeSound) {
            edits.sampleRateEnforced = this.state.sampleRate;
        }
        this.props.onApply(edits);
    }

    render () {
        const title = this.props.intl.formatMessage(messages.title);
        const rates = SAMPLE_RATES.includes(this.state.sampleRate) ?
            SAMPLE_RATES :
            [...SAMPLE_RATES, this.state.sampleRate].sort((a, b) => a - b);

        return (
            <Modal
                className={styles.formatModalContent}
                contentLabel={title}
                id="soundFormatModal"
                onRequestClose={this.props.onCancel}
            >
                <form
                    className={styles.soundModalBody}
                    onSubmit={this.handleApply}
                >
                    <label className={styles.formatRow}>
                        <span className={styles.formatLabel}>
                            <FormattedMessage
                                defaultMessage="New Sample Rate:"
                                description="Label for sample rate dropdown in Format Sound modal"
                                id="pm.soundEditor.formatModal.sampleRate"
                            />
                        </span>
                        <select
                            className={styles.formatSelect}
                            value={this.state.sampleRate}
                            onChange={this.handleRateChange}
                        >
                            {rates.map(rate => (
                                <option
                                    key={rate}
                                    value={rate}
                                >
                                    {`${rate} Hz`}
                                </option>
                            ))}
                        </select>
                    </label>

                    <div className={styles.formatHint}>
                        <FormattedMessage
                            defaultMessage="Choosing a higher sample rate than the current rate will not make the existing audio higher quality."
                            description="Warning about upsampling in Format Sound modal"
                            id="pm.soundEditor.formatModal.upsampleNote"
                        />
                    </div>

                    <div className={styles.formatScope}>
                        <div className={styles.formatLabel}>
                            <FormattedMessage
                                defaultMessage="Apply to:"
                                description="Label for scope radio options in Format Sound modal"
                                id="pm.soundEditor.formatModal.applyTo"
                            />
                        </div>
                        <label className={styles.formatRadio}>
                            <input
                                checked={!this.state.forceWholeSound}
                                name="soundFormatScope"
                                type="radio"
                                onChange={() => this.setState({forceWholeSound: false})}
                            />
                            <span>
                                <FormattedMessage
                                    defaultMessage="this selection"
                                    description="Apply format only to selection"
                                    id="pm.soundEditor.formatModal.thisSelection"
                                />
                            </span>
                        </label>
                        <label className={styles.formatRadio}>
                            <input
                                checked={this.state.forceWholeSound}
                                name="soundFormatScope"
                                type="radio"
                                onChange={() => this.setState({forceWholeSound: true})}
                            />
                            <span>
                                <FormattedMessage
                                    defaultMessage="whole sound"
                                    description="Apply format to whole sound"
                                    id="pm.soundEditor.formatModal.wholeSound"
                                />
                            </span>
                        </label>
                    </div>

                    <div className={styles.formatHint}>
                        <FormattedMessage
                            defaultMessage="If 'whole sound' is selected, all added audio will use the new sample rate."
                            description="Hint about whole sound option in Format Sound modal"
                            id="pm.soundEditor.formatModal.wholeSoundNote"
                        />
                    </div>

                    <div className={styles.soundModalFooter}>
                        <div />
                        <div className={styles.soundModalFooterRight}>
                            <button
                                className={styles.soundModalBtn}
                                type="button"
                                onClick={this.props.onCancel}
                            >
                                <FormattedMessage
                                    defaultMessage="Cancel"
                                    description="Cancel button in sound modal"
                                    id="gui.prompt.cancel"
                                />
                            </button>
                            <button
                                className={`${styles.soundModalBtn} ${styles.soundModalBtnPrimary}`}
                                type="submit"
                            >
                                <FormattedMessage
                                    defaultMessage="Apply"
                                    description="Apply button in sound modal"
                                    id="pm.soundEditor.modal.apply"
                                />
                            </button>
                        </div>
                    </div>
                </form>
            </Modal>
        );
    }
}

SoundFormatModal.propTypes = {
    intl: intlShape.isRequired,
    onApply: PropTypes.func.isRequired,
    onCancel: PropTypes.func.isRequired,
    sampleRate: PropTypes.number.isRequired
};

export default injectIntl(SoundFormatModal);
