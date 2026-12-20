import PropTypes from 'prop-types';
import React from 'react';

import VM from 'scratch-vm';

import SpriteLibrary from '../../containers/sprite-library.jsx';
import SpriteSelectorComponent from '../sprite-selector/sprite-selector.jsx';
import StageSelector from '../../containers/stage-selector.jsx';
import {STAGE_DISPLAY_SIZES} from '../../lib/layout-constants';
import {
    animateTargetSelectionMorph,
    findTargetCardElement,
    getTargetCardMetrics
} from '../../lib/uli-target-morph';

import styles from './target-pane.css';

/*
 * Pane that contains the sprite selector, sprite info, stage selector,
 * and the new sprite, costume and backdrop buttons
 * @param {object} props Props for the component
 * @returns {React.Component} rendered component
 */
class TargetPane extends React.Component {
    constructor (props) {
        super(props);
        this.paneEl = null;
        this.morphEl = null;
        this.morphHandle = null;
        this.lastSelectedSnapshot = null;
        this.setPaneRef = this.setPaneRef.bind(this);
        this.setMorphRef = this.setMorphRef.bind(this);
    }

    componentDidMount () {
        this.captureSelectedSnapshot();
    }

    componentDidUpdate (prevProps) {
        if (prevProps.editingTarget !== this.props.editingTarget) {
            this.runSelectionMorph(prevProps.editingTarget, this.props.editingTarget);
        }
        this.captureSelectedSnapshot();
    }

    componentWillUnmount () {
        if (this.morphHandle) {
            this.morphHandle.cancel();
            this.morphHandle = null;
        }
    }

    setPaneRef (el) {
        this.paneEl = el;
    }

    setMorphRef (el) {
        this.morphEl = el;
    }

    captureSelectedSnapshot () {
        if (!this.paneEl || !this.props.editingTarget) return;
        const selectedEl = findTargetCardElement(this.paneEl, this.props.editingTarget);
        const metrics = getTargetCardMetrics(selectedEl, this.paneEl);
        if (metrics) {
            this.lastSelectedSnapshot = metrics;
        }
    }

    runSelectionMorph (prevTargetId, nextTargetId) {
        if (!this.paneEl || !this.morphEl || !nextTargetId) return;

        let fromMetrics = null;
        if (this.morphHandle && this.morphEl.style.opacity !== '0') {
            fromMetrics = getTargetCardMetrics(this.morphEl, this.paneEl);
        }
        if (this.morphHandle) {
            this.morphHandle.cancel();
            this.morphHandle = null;
        }

        if (!fromMetrics && prevTargetId) {
            const prevEl = findTargetCardElement(this.paneEl, prevTargetId);
            fromMetrics = getTargetCardMetrics(prevEl, this.paneEl);
        }
        if (!fromMetrics) {
            fromMetrics = this.lastSelectedSnapshot;
        }

        const nextEl = findTargetCardElement(this.paneEl, nextTargetId);
        if (!fromMetrics || !nextEl) return;

        this.morphHandle = animateTargetSelectionMorph({
            paneEl: this.paneEl,
            morphEl: this.morphEl,
            fromMetrics,
            toEl: nextEl,
            onRevealTarget: () => {
                // Keep handle until animation finishes
            }
        });
    }

    render () {
        const {
            editingTarget,
            fileInputRef,
            hoveredTarget,
            spriteLibraryVisible,
            onActivateBlocksTab,
            onChangeSpriteDirection,
            onChangeSpriteDraggable,
            onChangeSpriteName,
            onChangeSpriteRotationStyle,
            onChangeSpriteSize,
            onChangeSpriteVisibility,
            onChangeSpriteX,
            onChangeSpriteY,
            onDeleteSprite,
            onDrop,
            onDuplicateSprite,
            onExportSprite,
            onFileUploadClick,
            onNewSpriteClick,
            onPaintSpriteClick,
            onRequestCloseSpriteLibrary,
            onSelectSprite,
            onSpriteUpload,
            onSurpriseSpriteClick,
            raiseSprites,
            stage,
            stageSize,
            sprites,
            vm,
            ...componentProps
        } = this.props;

        return (
            <div
                className={styles.targetPane}
                ref={this.setPaneRef}
                {...componentProps}
            >
                <div
                    aria-hidden="true"
                    className={styles.selectionMorph}
                    ref={this.setMorphRef}
                />

                <SpriteSelectorComponent
                    editingTarget={editingTarget}
                    hoveredTarget={hoveredTarget}
                    raised={raiseSprites}
                    selectedId={editingTarget}
                    spriteFileInput={fileInputRef}
                    sprites={sprites}
                    stageSize={stageSize}
                    onChangeSpriteDirection={onChangeSpriteDirection}
                    onChangeSpriteDraggable={onChangeSpriteDraggable}
                    onChangeSpriteName={onChangeSpriteName}
                    onChangeSpriteRotationStyle={onChangeSpriteRotationStyle}
                    onChangeSpriteSize={onChangeSpriteSize}
                    onChangeSpriteVisibility={onChangeSpriteVisibility}
                    onChangeSpriteX={onChangeSpriteX}
                    onChangeSpriteY={onChangeSpriteY}
                    onDeleteSprite={onDeleteSprite}
                    onDrop={onDrop}
                    onDuplicateSprite={onDuplicateSprite}
                    onExportSprite={onExportSprite}
                    onFileUploadClick={onFileUploadClick}
                    onNewSpriteClick={onNewSpriteClick}
                    onPaintSpriteClick={onPaintSpriteClick}
                    onSelectSprite={onSelectSprite}
                    onSpriteUpload={onSpriteUpload}
                    onSurpriseSpriteClick={onSurpriseSpriteClick}
                />
                <div className={styles.stageSelectorWrapper}>
                    {stage.id && <StageSelector
                        asset={
                            stage.costume &&
                            stage.costume.asset
                        }
                        backdropCount={stage.costumeCount}
                        id={stage.id}
                        selected={stage.id === editingTarget}
                        onSelect={onSelectSprite}
                    />}
                    <div>
                        {spriteLibraryVisible ? (
                            <SpriteLibrary
                                vm={vm}
                                onActivateBlocksTab={onActivateBlocksTab}
                                onRequestClose={onRequestCloseSpriteLibrary}
                            />
                        ) : null}
                    </div>
                </div>
            </div>
        );
    }
}

const spriteShape = PropTypes.shape({
    costume: PropTypes.shape({
        // asset is defined in scratch-storage's Asset.js
        asset: PropTypes.object, // eslint-disable-line react/forbid-prop-types
        url: PropTypes.string,
        name: PropTypes.string.isRequired,
        // The following are optional because costumes uploaded from disk
        // will not have these properties available
        bitmapResolution: PropTypes.number,
        rotationCenterX: PropTypes.number,
        rotationCenterY: PropTypes.number
    }),
    costumeCount: PropTypes.number,
    direction: PropTypes.number,
    draggable: PropTypes.bool,
    id: PropTypes.string,
    name: PropTypes.string,
    order: PropTypes.number,
    size: PropTypes.number,
    visibility: PropTypes.bool,
    x: PropTypes.number,
    y: PropTypes.number
});

TargetPane.propTypes = {
    editingTarget: PropTypes.string,
    extensionLibraryVisible: PropTypes.bool,
    fileInputRef: PropTypes.func,
    hoveredTarget: PropTypes.shape({
        hoveredSprite: PropTypes.string,
        receivedBlocks: PropTypes.bool
    }),
    onActivateBlocksTab: PropTypes.func.isRequired,
    onChangeSpriteDirection: PropTypes.func,
    onChangeSpriteDraggable: PropTypes.func,
    onChangeSpriteName: PropTypes.func,
    onChangeSpriteRotationStyle: PropTypes.func,
    onChangeSpriteSize: PropTypes.func,
    onChangeSpriteVisibility: PropTypes.func,
    onChangeSpriteX: PropTypes.func,
    onChangeSpriteY: PropTypes.func,
    onDeleteSprite: PropTypes.func,
    onDrop: PropTypes.func,
    onDuplicateSprite: PropTypes.func,
    onExportSprite: PropTypes.func,
    onFileUploadClick: PropTypes.func,
    onNewSpriteClick: PropTypes.func,
    onPaintSpriteClick: PropTypes.func,
    onRequestCloseExtensionLibrary: PropTypes.func,
    onRequestCloseSpriteLibrary: PropTypes.func,
    onSelectSprite: PropTypes.func,
    onSpriteUpload: PropTypes.func,
    onSurpriseSpriteClick: PropTypes.func,
    raiseSprites: PropTypes.bool,
    spriteLibraryVisible: PropTypes.bool,
    sprites: PropTypes.objectOf(spriteShape),
    stage: spriteShape,
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired,
    vm: PropTypes.instanceOf(VM)
};

export default TargetPane;
