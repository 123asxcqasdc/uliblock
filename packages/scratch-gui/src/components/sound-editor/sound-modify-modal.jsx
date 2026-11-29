import React from 'react';
import PropTypes from 'prop-types';
import {defineMessages, FormattedMessage, injectIntl, intlShape} from 'react-intl';
import Modal from '../../containers/modal.jsx';
import playIcon from './icon--play.svg';
import stopIcon from './icon--stop.svg';
import styles from './sound-editor.css';

const messages = defineMessages({
    title: {
        id: 'pm.soundEditor.modifyModal.title',
        defaultMessage: 'Modify Sound',
        description: 'Title of the Modify Sound modal'
    },
    pitch: {
        id: 'pm.soundEditor.modifyModal.pitch',
        defaultMessage: 'Pitch',
        description: 'Label for the pitch slider in Modify Sound modal'
    },
    volume: {
        id: 'pm.soundEditor.modifyModal.volume',
        defaultMessage: 'Volume',
        description: 'Label for the volume slider in Modify Sound modal'
    },
    playPreview: {
        id: 'gui.soundEditor.play',
        defaultMessage: 'Play',
        description: 'Play sound preview'
    },
    stopPreview: {
        id: 'gui.soundEditor.stop',
        defaultMessage: 'Stop',
        description: 'Stop sound preview'
    }
});

class SoundModifyModal extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            pitch: 0,
            volume: 1,
            playing: false
        };
        this.audioContext = null;
        this.gainNode = null;
        this.bufferSource = null;

        this.handleTogglePreview = this.handleTogglePreview.bind(this);
        this.handlePitchChange = this.handlePitchChange.bind(this);
        this.handlePitchNumberChange = this.handlePitchNumberChange.bind(this);
        this.handleVolumeChange = this.handleVolumeChange.bind(this);
        this.handleVolumeNumberChange = this.handleVolumeNumberChange.bind(this);
        this.handleReset = this.handleReset.bind(this);
        this.handleApply = this.handleApply.bind(this);
        this.handleClose = this.handleClose.bind(this);
    }

    componentWillUnmount () {
        this.cleanupAudio();
    }

    cleanupAudio () {
        if (this.bufferSource) {
            try {
                this.bufferSource.onended = null;
                this.bufferSource.stop();
            } catch {
                // Ignore if already stopped
            }
            this.bufferSource = null;
        }
        if (this.audioContext) {
            try {
                this.audioContext.close();
            } catch {
                // Ignore close errors
            }
            this.audioContext = null;
            this.gainNode = null;
        }
    }

    ensureAudioContext () {
        if (!this.audioContext) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            this.audioContext = new AudioCtx();
            this.gainNode = this.audioContext.createGain();
            this.gainNode.gain.value = this.state.volume;
            this.gainNode.connect(this.audioContext.destination);
        }
        if (this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }
    }

    stopPreview () {
        if (this.bufferSource) {
            try {
                this.bufferSource.onended = null;
                this.bufferSource.stop();
            } catch {
                // Ignore
            }
            this.bufferSource = null;
        }
        this.setState({playing: false});
    }

    startPreview () {
        const selection = this.props.getSelectionBuffer();
        if (!selection || !selection.samples || selection.samples.length === 0) return;
        this.ensureAudioContext();
        this.stopPreview();

        const properBuffer = this.audioContext.createBuffer(
            1,
            selection.samples.length,
            selection.sampleRate
        );
        properBuffer.getChannelData(0).set(selection.samples);

        const source = this.audioContext.createBufferSource();
        source.buffer = properBuffer;
        source.detune.value = this.state.pitch * 10;
        source.connect(this.gainNode);
        source.onended = () => {
            if (this.bufferSource === source) {
                this.bufferSource = null;
                this.setState({playing: false});
            }
        };
        this.bufferSource = source;
        source.start(0);
        this.setState({playing: true});
    }

    handleTogglePreview () {
        if (this.state.playing) {
            this.stopPreview();
        } else {
            this.startPreview();
        }
    }

    applyLiveAudioParams (pitch, volume) {
        if (this.bufferSource) {
            this.bufferSource.detune.value = pitch * 10;
        }
        if (this.gainNode) {
            this.gainNode.gain.value = volume;
        }
    }

    handlePitchChange (e) {
        const val = Number(e.target.value);
        const pitch = Number.isFinite(val) ? Math.max(-360, Math.min(360, val)) : 0;
        this.setState({pitch});
        this.applyLiveAudioParams(pitch, this.state.volume);
    }

    handlePitchNumberChange (e) {
        if (e.target.value === '' || e.target.value === '-') {
            this.setState({pitch: e.target.value});
            return;
        }
        this.handlePitchChange(e);
    }

    handleVolumeChange (e) {
        const val = Number(e.target.value);
        const volume = Number.isFinite(val) ? Math.max(0, Math.min(2, val)) : 1;
        this.setState({volume});
        this.applyLiveAudioParams(this.state.pitch, volume);
    }

    handleVolumeNumberChange (e) {
        const raw = Number(e.target.value);
        const volume = Number.isFinite(raw) ? Math.max(0, Math.min(2, raw / 100)) : 1;
        this.setState({volume});
        this.applyLiveAudioParams(this.state.pitch, volume);
    }

    handleReset () {
        this.setState({pitch: 0, volume: 1});
        this.applyLiveAudioParams(0, 1);
    }

    handleClose () {
        this.cleanupAudio();
        this.props.onCancel();
    }

    handleApply (e) {
        e.preventDefault();
        const pitchNum = Number(this.state.pitch);
        const truePitch = Number.isFinite(pitchNum) ? Math.max(-360, Math.min(360, pitchNum)) : 0;
        const volNum = Number(this.state.volume);
        const trueVolume = Number.isFinite(volNum) ? Math.max(0, Math.min(2, volNum)) : 1;
        this.cleanupAudio();
        this.props.onApply({
            pitch: truePitch * 10,
            volume: trueVolume
        });
    }

    render () {
        const title = this.props.intl.formatMessage(messages.title);
        const numericPitch = Number.isFinite(Number(this.state.pitch)) ? Number(this.state.pitch) : 0;
        const volumePercent = Math.round(this.state.volume * 100);

        return (
            <Modal
                className={styles.soundModalContent}
                contentLabel={title}
                id="soundModifyModal"
                onRequestClose={this.handleClose}
            >
                <form
                    className={styles.soundModalBody}
                    onSubmit={this.handleApply}
                >
                    <div className={styles.modifyControlsRow}>
                        <div className={styles.modifySliderCol}>
                            <div className={styles.modifySliderTitle}>
                                <FormattedMessage {...messages.pitch} />
                            </div>
                            <div className={styles.modifyRangeWrap}>
                                <input
                                    className={styles.modifyRange}
                                    max={360}
                                    min={-360}
                                    step={1}
                                    type="range"
                                    value={numericPitch}
                                    onChange={this.handlePitchChange}
                                />
                            </div>
                            <input
                                className={styles.modifyNumberInput}
                                max={360}
                                min={-360}
                                step={1}
                                type="number"
                                value={this.state.pitch}
                                onChange={this.handlePitchNumberChange}
                            />
                        </div>

                        <div className={styles.modifySliderCol}>
                            <div className={styles.modifySliderTitle}>
                                <FormattedMessage {...messages.volume} />
                            </div>
                            <div className={styles.modifyRangeWrap}>
                                <input
                                    className={styles.modifyRange}
                                    max={2}
                                    min={0}
                                    step={0.01}
                                    type="range"
                                    value={this.state.volume}
                                    onChange={this.handleVolumeChange}
                                />
                            </div>
                            <input
                                className={styles.modifyNumberInput}
                                max={200}
                                min={0}
                                step={1}
                                type="number"
                                value={volumePercent}
                                onChange={this.handleVolumeNumberChange}
                            />
                        </div>

                        <button
                            className={styles.modifyPreviewButton}
                            title={this.props.intl.formatMessage(
                                this.state.playing ? messages.stopPreview : messages.playPreview
                            )}
                            type="button"
                            onClick={this.handleTogglePreview}
                        >
                            <img
                                draggable={false}
                                src={this.state.playing ? stopIcon : playIcon}
                            />
                        </button>
                    </div>

                    <div className={styles.soundModalFooter}>
                        <button
                            className={styles.soundModalBtn}
                            type="button"
                            onClick={this.handleReset}
                        >
                            <FormattedMessage
                                defaultMessage="Reset"
                                description="Button to reset Modify Sound values"
                                id="pm.soundEditor.modifyModal.reset"
                            />
                        </button>
                        <div className={styles.soundModalFooterRight}>
                            <button
                                className={styles.soundModalBtn}
                                type="button"
                                onClick={this.handleClose}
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

SoundModifyModal.propTypes = {
    getSelectionBuffer: PropTypes.func.isRequired,
    intl: intlShape.isRequired,
    onApply: PropTypes.func.isRequired,
    onCancel: PropTypes.func.isRequired
};

export default injectIntl(SoundModifyModal);
