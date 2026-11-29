import {STAGE_DISPLAY_SIZES} from '../lib/layout-constants.js';

const SET_STAGE_SIZE = 'scratch-gui/StageSize/SET_STAGE_SIZE';
const SET_RIGHT_PANE_COLLAPSED = 'scratch-gui/StageSize/SET_RIGHT_PANE_COLLAPSED';

const initialState = {
    stageSize: STAGE_DISPLAY_SIZES.full,
    rightPaneCollapsed: false
};

const reducer = function (state, action) {
    if (typeof state === 'undefined') state = initialState;
    switch (action.type) {
    case SET_STAGE_SIZE:
        return Object.assign({}, state, {
            stageSize: action.stageSize
        });
    case SET_RIGHT_PANE_COLLAPSED:
        return Object.assign({}, state, {
            rightPaneCollapsed: Boolean(action.collapsed)
        });
    default:
        return state;
    }
};

const setStageSize = function (stageSize) {
    return {
        type: SET_STAGE_SIZE,
        stageSize: stageSize
    };
};

const setRightPaneCollapsed = function (collapsed) {
    return {
        type: SET_RIGHT_PANE_COLLAPSED,
        collapsed: collapsed
    };
};

export {
    reducer as default,
    initialState as stageSizeInitialState,
    setStageSize,
    setRightPaneCollapsed
};
