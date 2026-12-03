import AddonHooks from '../addons/hooks';
import LazyScratchBlocks from './tw-lazy-scratch-blocks';
import UndoGroup from '../addons/addons/editor-devtools/UndoGroup';
import {playBlockDustEffect} from './uli-dust-blocks';

const nextTick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));

const isBlockDisposed = block => (
    !block ||
    (typeof block.isDisposed === 'function' ? block.isDisposed() : !block.workspace)
);

const getBlockHeightWidthSafe = block => {
    try {
        if (block && typeof block.getHeightWidth === 'function') {
            const hw = block.getHeightWidth();
            return {
                width: Number(hw && hw.width) || 0,
                height: Number(hw && hw.height) || 0
            };
        }
    } catch (_e) {
        // ignore
    }
    return {width: 0, height: 0};
};

const isExtensionHatInRuntime = (runtime, opcode) => {
    if (!runtime || !Array.isArray(runtime._blockInfo) || !opcode) return false;
    const opStr = String(opcode);
    const sep = opStr.indexOf('_');
    if (sep <= 0) return false;
    const extId = opStr.slice(0, sep);
    for (const cat of runtime._blockInfo) {
        if (!cat || cat.id !== extId || !Array.isArray(cat.blocks)) continue;
        for (const entry of cat.blocks) {
            if (!entry || !entry.info) continue;
            const fullOp = (entry.json && entry.json.type) || `${extId}_${entry.info.opcode}`;
            if (fullOp !== opStr) continue;
            const bt = String(entry.info.blockType || '').toLowerCase();
            if (bt === 'hat' || bt === 'event') return true;
        }
    }
    return false;
};

const isVmHatBlock = (runtime, vmBlock) => {
    if (!vmBlock) return false;
    if (runtime && typeof runtime.getIsHat === 'function' && runtime.getIsHat(vmBlock.opcode)) {
        return true;
    }
    if (vmBlock.opcode === 'procedures_definition') {
        return true;
    }
    if (isExtensionHatInRuntime(runtime, vmBlock.opcode)) {
        return true;
    }
    return false;
};

const isBlocklyHatBlock = (runtime, block) => {
    if (!block) return false;
    const opcode = block.type;
    if (opcode === 'procedures_prototype') {
        return false;
    }
    if (runtime && typeof runtime.getIsHat === 'function' && runtime.getIsHat(opcode)) {
        return true;
    }
    if (opcode === 'procedures_definition') {
        return true;
    }
    if (isExtensionHatInRuntime(runtime, opcode)) {
        return true;
    }
    return (
        block.previousConnection === null &&
        block.outputConnection === null &&
        block.nextConnection !== null
    );
};

const getProcedureDefProcCodeBlockly = defBlock => {
    try {
        if (!defBlock || defBlock.type !== 'procedures_definition') return null;
        const input = defBlock.getInput('custom_block');
        const proto = input && input.connection ? input.connection.targetBlock() : null;
        if (proto && typeof proto.getProcCode === 'function') {
            return proto.getProcCode();
        }
    } catch (_e) {
        // ignore
    }
    return null;
};

const getCalledProcCodesInTargetVm = (target, excludedTopIds) => {
    const called = new Set();
    if (!target || !target.blocks) return called;
    const scriptIds = typeof target.blocks.getScripts === 'function' ? target.blocks.getScripts() : [];
    const visit = blockId => {
        if (!blockId) return;
        const b = target.blocks.getBlock(blockId);
        if (!b) return;
        if (b.opcode === 'procedures_call' && b.mutation && b.mutation.proccode) {
            called.add(b.mutation.proccode);
        }
        if (b.next) visit(b.next);
        const inputs = b.inputs || {};
        for (const key of Object.keys(inputs)) {
            const inp = inputs[key];
            if (inp && inp.block) visit(inp.block);
        }
    };
    for (const scriptId of scriptIds) {
        if (excludedTopIds && excludedTopIds.has(scriptId)) continue;
        visit(scriptId);
    }
    return called;
};

const getVmBlockSafe = (blocksContainer, blockId) => {
    if (!blocksContainer || !blockId) return null;
    if (typeof blocksContainer.getBlock === 'function') {
        return blocksContainer.getBlock(blockId);
    }
    return blocksContainer._blocks ? blocksContainer._blocks[blockId] || null : null;
};

const inspectTargetCodeCleanup = (target, runtime, {workspace = null} = {}) => {
    const res = {
        totalScripts: 0,
        hatlessIds: [],
        emptyHatIds: [],
        unusedLocalVarIds: [],
        unusedLocalListIds: []
    };
    if (!target || !target.blocks) return res;

    const blocksObj = target.blocks._blocks || {};
    const scriptIds = typeof target.blocks.getScripts === 'function' ?
        target.blocks.getScripts() :
        Object.keys(blocksObj).filter(id => blocksObj[id] && blocksObj[id].topLevel && !blocksObj[id].shadow);

    res.totalScripts = scriptIds.length;

    const isHatId = id => {
        const b = getVmBlockSafe(target.blocks, id);
        if (!b || b.shadow) return true;
        if (isVmHatBlock(runtime, b)) return true;
        if (workspace && typeof workspace.getBlockById === 'function') {
            const wb = workspace.getBlockById(id);
            if (wb && !isBlockDisposed(wb) && isBlocklyHatBlock(runtime, wb)) {
                return true;
            }
        }
        return false;
    };

    const hatlessSet = new Set();
    for (const id of scriptIds) {
        const b = getVmBlockSafe(target.blocks, id);
        if (!b || b.shadow) continue;
        if (!isHatId(id)) {
            hatlessSet.add(id);
            res.hatlessIds.push(id);
        }
    }

    const calledProcCodes = getCalledProcCodesInTargetVm(target, hatlessSet);

    for (const id of scriptIds) {
        const b = getVmBlockSafe(target.blocks, id);
        if (!b || b.shadow || hatlessSet.has(id)) continue;
        const nextBlock = b.next ? getVmBlockSafe(target.blocks, b.next) : null;
        if (!nextBlock) {
            if (b.opcode === 'procedures_definition') {
                const customInput = b.inputs && b.inputs.custom_block;
                const proto = customInput && customInput.block ?
                    getVmBlockSafe(target.blocks, customInput.block) :
                    null;
                const procCode = proto && proto.mutation ? proto.mutation.proccode : null;
                if (!procCode || !calledProcCodes.has(procCode)) {
                    res.emptyHatIds.push(id);
                }
            } else {
                res.emptyHatIds.push(id);
            }
        }
    }

    const allRefs = typeof target.blocks.getAllVariableAndListReferences === 'function' ?
        target.blocks.getAllVariableAndListReferences() :
        {};
    const variables = target.variables || {};
    for (const varId of Object.keys(variables)) {
        const v = variables[varId];
        if (!v || !v.isLocal) continue;
        const refs = allRefs[varId];
        if (!refs || refs.length === 0) {
            if (v.type === 'list') {
                res.unusedLocalListIds.push(varId);
            } else {
                res.unusedLocalVarIds.push(varId);
            }
        }
    }

    return res;
};

const scanProjectCleanupStats = vm => {
    const stats = {
        targetCount: 0,
        totalScripts: 0,
        hatlessScripts: 0,
        emptyHats: 0,
        orphanedReporters: 0,
        unusedLocalVars: 0,
        unusedLocalLists: 0
    };
    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) return stats;

    const runtime = vm.runtime;
    const targets = runtime.targets.filter(t => t && t.isOriginal);
    stats.targetCount = targets.length;

    const activeTargetId = vm.editingTarget ? vm.editingTarget.id : null;
    const activeWorkspace = AddonHooks.blocklyWorkspace || null;

    for (const target of targets) {
        if (!target.blocks) continue;
        const inspected = inspectTargetCodeCleanup(target, runtime, {
            workspace: target.id === activeTargetId ? activeWorkspace : null
        });
        stats.totalScripts += inspected.totalScripts;
        stats.hatlessScripts += inspected.hatlessIds.length;
        stats.emptyHats += inspected.emptyHatIds.length;
        stats.unusedLocalVars += inspected.unusedLocalVarIds.length;
        stats.unusedLocalLists += inspected.unusedLocalListIds.length;
    }

    return stats;
};

const SCRIPTS_PER_COLUMN = 5;
const LONG_HORIZONTAL_WIDTH = 600;
const LONG_INLINE_REPORTERS = 6;

const countMaxInlineReporters = block => {
    if (!block || isBlockDisposed(block)) return 0;

    const countExprReporters = (expr, seenExpr = new Set()) => {
        if (!expr || isBlockDisposed(expr)) return 0;
        const exprKey = expr.id || expr;
        if (seenExpr.has(exprKey)) return 0;
        seenExpr.add(exprKey);

        let total = 1;
        const inputs = Array.isArray(expr.inputList) ? expr.inputList : [];
        for (const input of inputs) {
            const target = input && input.connection && typeof input.connection.targetBlock === 'function' ?
                input.connection.targetBlock() :
                null;
            if (target && !isBlockDisposed(target) && target.outputConnection) {
                total += countExprReporters(target, seenExpr);
            }
        }
        return total;
    };

    let maxInStack = 0;
    const visited = new Set();
    const stack = [block];

    while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || isBlockDisposed(cur)) continue;
        const key = cur.id || cur;
        if (visited.has(key)) continue;
        visited.add(key);

        try {
            let rowReporters = 0;
            const inputs = Array.isArray(cur.inputList) ? cur.inputList : [];
            for (const input of inputs) {
                const target = input && input.connection && typeof input.connection.targetBlock === 'function' ?
                    input.connection.targetBlock() :
                    null;
                if (!target || isBlockDisposed(target)) continue;
                if (target.outputConnection) {
                    rowReporters += countExprReporters(target);
                } else if (target.previousConnection) {
                    stack.push(target);
                }
            }
            if (rowReporters > maxInStack) {
                maxInStack = rowReporters;
            }

            if (typeof cur.getNextBlock === 'function') {
                const next = cur.getNextBlock();
                if (next && !isBlockDisposed(next)) {
                    stack.push(next);
                }
            }
        } catch (_e) {
            // ignore
        }
    }

    return maxInStack;
};

const getScriptHorizontalMetrics = (block, maxWidths) => {
    const hw = getBlockHeightWidthSafe(block);
    const widthWithComments = Math.max(hw.width, (maxWidths && maxWidths[block.id]) || 0);
    const maxInlineReporters = widthWithComments > 0 ? 0 : countMaxInlineReporters(block);
    return {
        width: widthWithComments,
        height: hw.height,
        maxInlineReporters
    };
};

const isLongHorizontalScript = metrics => (
    metrics.width > 0 ?
        metrics.width >= LONG_HORIZONTAL_WIDTH :
        metrics.maxInlineReporters >= LONG_INLINE_REPORTERS
);

const getOrderedTopBlockColumns = (workspace, {separateOrphans = true, longestRight = true} = {}) => {
    const topBlocks = workspace.getTopBlocks();
    const maxWidths = {};

    if (separateOrphans) {
        const topComments = workspace.getTopComments();
        for (const comment of topComments) {
            if (!comment || isBlockDisposed(comment.block_)) continue;
            if (comment.setVisible) {
                try {
                    comment.setVisible(false);
                    comment.needsAutoPositioning_ = true;
                    comment.setVisible(true);

                    const right = comment.getBoundingRectangle().bottomRight.x;
                    const root = comment.block_.getRootBlock();
                    if (root && !isBlockDisposed(root)) {
                        const left = root.getBoundingRectangle().topLeft.x;
                        maxWidths[root.id] = Math.max(right - left, maxWidths[root.id] || 0);
                    }
                } catch (_e) {
                    // ignore comment layout edge cases
                }
            }
        }
    }

    const orphans = {x: -999999, count: 0, blocks: []};
    const scriptItems = [];

    for (const topBlock of topBlocks) {
        if (isBlockDisposed(topBlock)) continue;
        const xy = topBlock.getRelativeToSurfaceXY();

        if (separateOrphans && topBlock.outputConnection) {
            orphans.blocks.push(topBlock);
            continue;
        }

        const metrics = getScriptHorizontalMetrics(topBlock, maxWidths);
        scriptItems.push({
            block: topBlock,
            xy,
            width: metrics.width,
            height: metrics.height,
            maxInlineReporters: metrics.maxInlineReporters
        });
    }

    const compareByHorizontalWidth = (a, b) => (
        (a.width - b.width) ||
        (a.maxInlineReporters - b.maxInlineReporters) ||
        (a.height - b.height) ||
        (a.xy.y - b.xy.y) ||
        (a.xy.x - b.xy.x)
    );

    const compareByPosition = (a, b) => (
        (a.xy.x - b.xy.x) ||
        (a.xy.y - b.xy.y)
    );

    const cols = [];

    if (longestRight) {
        const normalItems = [];
        const longItems = [];
        for (const item of scriptItems) {
            if (isLongHorizontalScript(item)) {
                longItems.push(item);
            } else {
                normalItems.push(item);
            }
        }

        normalItems.sort(compareByHorizontalWidth);
        longItems.sort(compareByHorizontalWidth);

        for (let i = 0; i < normalItems.length; i += SCRIPTS_PER_COLUMN) {
            const chunk = normalItems.slice(i, i + SCRIPTS_PER_COLUMN);
            cols.push({
                x: cols.length,
                count: chunk.length,
                blocks: chunk.map(item => item.block)
            });
        }

        if (longItems.length > 0) {
            cols.push({
                x: cols.length,
                count: longItems.length,
                blocks: longItems.map(item => item.block)
            });
        }
    } else {
        const sortedItems = scriptItems.slice().sort(compareByPosition);
        for (let i = 0; i < sortedItems.length; i += SCRIPTS_PER_COLUMN) {
            const chunk = sortedItems.slice(i, i + SCRIPTS_PER_COLUMN);
            cols.push({
                x: cols.length,
                count: chunk.length,
                blocks: chunk.map(item => item.block)
            });
        }
    }

    return {cols, orphans, maxWidths};
};

const deleteUnusedLocalsSilently = workspace => {
    const map = workspace.getVariableMap();
    if (!map) return {varsRemoved: 0, listsRemoved: 0};

    let varsRemoved = 0;
    let listsRemoved = 0;

    const vars = map.getVariablesOfType('').slice();
    for (const row of vars) {
        if (row.isLocal) {
            const usages = map.getVariableUsesById(row.getId());
            if (!usages || usages.length === 0) {
                workspace.deleteVariableById(row.getId());
                varsRemoved++;
            }
        }
    }

    const lists = map.getVariablesOfType('list').slice();
    for (const row of lists) {
        if (row.isLocal) {
            const usages = map.getVariableUsesById(row.getId());
            if (!usages || usages.length === 0) {
                workspace.deleteVariableById(row.getId());
                listsRemoved++;
            }
        }
    }

    return {varsRemoved, listsRemoved};
};

const layoutColumnsCleanUpPlus = ({
    workspace,
    makeSpaceForBlock = null,
    removeOrphans = true,
    removeUnusedVarsAndLists = true,
    longestRight = true,
    animateDust = true
}) => {
    const result = getOrderedTopBlockColumns(workspace, {separateOrphans: true, longestRight});
    const columns = result.cols;
    let orphansRemoved = 0;

    if (result.orphans.blocks.length > 0 && !makeSpaceForBlock) {
        if (removeOrphans) {
            let dustIndex = 0;
            for (const orphanBlock of result.orphans.blocks) {
                if (!isBlockDisposed(orphanBlock)) {
                    if (animateDust && workspace && workspace.rendered) {
                        playBlockDustEffect(orphanBlock, {
                            playSound: dustIndex === 0,
                            cascadeDelayMs: Math.min(dustIndex, 10) * 26
                        });
                        dustIndex++;
                    }
                    orphanBlock.dispose(false);
                    orphansRemoved++;
                }
            }
        } else {
            columns.unshift(result.orphans);
        }
    }

    const maxWidths = result.maxWidths;
    let cursorX = 48;

    for (const column of columns) {
        let cursorY = 64;
        let maxWidth = 0;

        for (const block of column.blocks) {
            if (isBlockDisposed(block)) continue;
            const extraWidth = block === makeSpaceForBlock ? 380 : 0;
            const extraHeight = block === makeSpaceForBlock ? 480 : 72;
            const xy = block.getRelativeToSurfaceXY();
            if (cursorX - xy.x !== 0 || cursorY - xy.y !== 0) {
                block.moveBy(cursorX - xy.x, cursorY - xy.y);
            }
            const heightWidth = getBlockHeightWidthSafe(block);
            cursorY += heightWidth.height + extraHeight;

            const maxWidthWithComments = maxWidths[block.id] || 0;
            maxWidth = Math.max(maxWidth, Math.max(heightWidth.width + extraWidth, maxWidthWithComments));
        }

        cursorX += maxWidth + 96;
    }

    const topComments = workspace.getTopComments();
    for (const comment of topComments) {
        if (comment && comment.setVisible) {
            comment.setVisible(false);
            comment.needsAutoPositioning_ = true;
            comment.setVisible(true);
        }
    }

    let varsRemoved = 0;
    let listsRemoved = 0;
    if (removeUnusedVarsAndLists) {
        const localRes = deleteUnusedLocalsSilently(workspace);
        varsRemoved = localRes.varsRemoved;
        listsRemoved = localRes.listsRemoved;
    }

    return {orphansRemoved, varsRemoved, listsRemoved};
};

const cleanCurrentWorkspaceBlocks = ({
    workspace,
    vm,
    removeHatless = true,
    removeEmptyHats = true,
    removeUnusedLocals = true,
    runCleanUpPlus = true,
    longestRight = true,
    animateDust = true
}) => {
    const stats = {
        hatlessRemoved: 0,
        emptyHatsRemoved: 0,
        orphansRemoved: 0,
        varsRemoved: 0,
        listsRemoved: 0
    };
    if (!workspace || !vm || !vm.runtime) return stats;

    const runtime = vm.runtime;
    UndoGroup.startUndoGroup(workspace);

    try {
        const topBlocks = workspace.getTopBlocks().slice();
        const blocksToDelete = [];
        const deleteIdSet = new Set();

        if (removeHatless) {
            for (const topBlock of topBlocks) {
                if (isBlockDisposed(topBlock)) continue;
                if (!isBlocklyHatBlock(runtime, topBlock)) {
                    blocksToDelete.push({block: topBlock, kind: topBlock.outputConnection ? 'orphan' : 'hatless'});
                    deleteIdSet.add(topBlock.id);
                }
            }
        }

        if (removeEmptyHats) {
            const calledProcCodes = new Set();
            for (const topBlock of topBlocks) {
                if (isBlockDisposed(topBlock) || deleteIdSet.has(topBlock.id)) continue;
                const descendants = topBlock.getDescendants(false);
                for (const d of descendants) {
                    if (d.type === 'procedures_call' && typeof d.getProcCode === 'function') {
                        calledProcCodes.add(d.getProcCode());
                    }
                }
            }

            for (const topBlock of topBlocks) {
                if (isBlockDisposed(topBlock) || deleteIdSet.has(topBlock.id)) continue;
                if (!isBlocklyHatBlock(runtime, topBlock)) continue;
                if (topBlock.getNextBlock() === null) {
                    if (topBlock.type === 'procedures_definition') {
                        const procCode = getProcedureDefProcCodeBlockly(topBlock);
                        if (procCode && calledProcCodes.has(procCode)) {
                            continue;
                        }
                    }
                    blocksToDelete.push({block: topBlock, kind: 'emptyHat'});
                    deleteIdSet.add(topBlock.id);
                }
            }
        }

        let dustIndex = 0;
        for (const item of blocksToDelete) {
            if (!isBlockDisposed(item.block)) {
                if (animateDust && workspace.rendered) {
                    playBlockDustEffect(item.block, {
                        playSound: dustIndex === 0,
                        cascadeDelayMs: Math.min(dustIndex, 10) * 26
                    });
                    dustIndex++;
                }
                item.block.dispose(false);
                if (item.kind === 'emptyHat') {
                    stats.emptyHatsRemoved++;
                } else {
                    stats.hatlessRemoved++;
                }
            }
        }

        if (runCleanUpPlus) {
            const cleanRes = layoutColumnsCleanUpPlus({
                workspace,
                makeSpaceForBlock: null,
                removeOrphans: true,
                removeUnusedVarsAndLists: removeUnusedLocals,
                longestRight,
                animateDust
            });
            stats.orphansRemoved += cleanRes.orphansRemoved;
            stats.varsRemoved += cleanRes.varsRemoved;
            stats.listsRemoved += cleanRes.listsRemoved;
        } else if (removeUnusedLocals) {
            const localRes = deleteUnusedLocalsSilently(workspace);
            stats.varsRemoved += localRes.varsRemoved;
            stats.listsRemoved += localRes.listsRemoved;
        }
    } finally {
        UndoGroup.endUndoGroup(workspace);
    }

    return stats;
};

const flushBlocklyEvents = ScratchBlocks => {
    try {
        if (
            ScratchBlocks &&
            ScratchBlocks.Events &&
            typeof ScratchBlocks.Events.fireNow_ === 'function' &&
            Array.isArray(ScratchBlocks.Events.FIRE_QUEUE_) &&
            ScratchBlocks.Events.FIRE_QUEUE_.length > 0
        ) {
            ScratchBlocks.Events.fireNow_();
        }
    } catch (_e) {
        // ignore
    }
};

const waitForBlocklyWorkspace = async (ScratchBlocks, timeoutMs = 1500) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const ws = AddonHooks.blocklyWorkspace ||
            (ScratchBlocks && ScratchBlocks.getMainWorkspace && ScratchBlocks.getMainWorkspace());
        if (ws && !ws.isDisposed) {
            await nextFrame();
            await nextTick(20);
            return ws;
        }
        await nextTick(30);
    }
    return AddonHooks.blocklyWorkspace ||
        (ScratchBlocks && ScratchBlocks.getMainWorkspace && ScratchBlocks.getMainWorkspace()) ||
        null;
};

const switchEditingTargetAndWait = async (vm, targetId) => {
    if (!vm || !targetId) return;
    if (vm.editingTarget && vm.editingTarget.id === targetId) return;

    let resolved = false;
    let onWsUpdate = null;
    const wsPromise = new Promise(resolve => {
        onWsUpdate = () => {
            if (!resolved) {
                resolved = true;
                resolve();
            }
        };
        if (typeof vm.addListener === 'function') {
            vm.addListener('workspaceUpdate', onWsUpdate);
        } else if (typeof vm.on === 'function') {
            vm.on('workspaceUpdate', onWsUpdate);
        } else {
            resolved = true;
            resolve();
        }
        setTimeout(() => {
            if (!resolved) {
                resolved = true;
                resolve();
            }
        }, 120);
    });

    vm.setEditingTarget(targetId);
    await wsPromise;
    if (onWsUpdate) {
        if (typeof vm.removeListener === 'function') {
            vm.removeListener('workspaceUpdate', onWsUpdate);
        } else if (typeof vm.off === 'function') {
            vm.off('workspaceUpdate', onWsUpdate);
        }
    }
    await nextFrame();
    await nextTick(15);
};

const deleteVmBlockTreeSafe = (target, blockId) => {
    if (!target || !target.blocks || !blockId) return false;
    const exists = getVmBlockSafe(target.blocks, blockId);
    if (!exists) return false;
    if (typeof target.blocks.deleteBlock === 'function') {
        target.blocks.deleteBlock(blockId);
        return true;
    }
    if (target.blocks._blocks && target.blocks._blocks[blockId]) {
        delete target.blocks._blocks[blockId];
        return true;
    }
    return false;
};

const cleanTargetVmLeftovers = (target, runtime, workspace, cleanupOpts) => {
    const extra = {
        hatlessRemoved: 0,
        emptyHatsRemoved: 0,
        varsRemoved: 0,
        listsRemoved: 0
    };
    if (!target || !target.blocks) return extra;

    const inspected = inspectTargetCodeCleanup(target, runtime, {workspace});

    if (cleanupOpts.removeHatless) {
        for (const id of inspected.hatlessIds) {
            if (deleteVmBlockTreeSafe(target, id)) {
                extra.hatlessRemoved++;
            }
        }
    }

    if (cleanupOpts.removeEmptyHats) {
        for (const id of inspected.emptyHatIds) {
            if (deleteVmBlockTreeSafe(target, id)) {
                extra.emptyHatsRemoved++;
            }
        }
    }

    // Also remove any orphaned procedures_prototype blocks detached from parent
    const blocksObj = target.blocks._blocks || {};
    for (const id of Object.keys(blocksObj)) {
        const b = blocksObj[id];
        if (b && b.opcode === 'procedures_prototype' && !b.parent) {
            deleteVmBlockTreeSafe(target, id);
        }
    }

    if (cleanupOpts.removeUnusedLocals) {
        const recheck = inspectTargetCodeCleanup(target, runtime, {workspace});
        for (const varId of recheck.unusedLocalVarIds) {
            if (typeof target.deleteVariable === 'function') {
                target.deleteVariable(varId);
                extra.varsRemoved++;
            } else if (target.variables && target.variables[varId]) {
                delete target.variables[varId];
                extra.varsRemoved++;
            }
        }
        for (const listId of recheck.unusedLocalListIds) {
            if (typeof target.deleteVariable === 'function') {
                target.deleteVariable(listId);
                extra.listsRemoved++;
            } else if (target.variables && target.variables[listId]) {
                delete target.variables[listId];
                extra.listsRemoved++;
            }
        }
    }

    return extra;
};

const cleanAllProjectTargets = async ({
    vm,
    activeTabIndex = 0,
    onActivateTab,
    options = {},
    onProgress,
    isRu = false
}) => {
    const summary = {
        targetsProcessed: 0,
        targetsModified: 0,
        hatlessRemoved: 0,
        emptyHatsRemoved: 0,
        orphansRemoved: 0,
        varsRemoved: 0,
        listsRemoved: 0
    };

    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) {
        return summary;
    }

    const ScratchBlocks = LazyScratchBlocks.get();
    const originalTargetId = vm.editingTarget ? vm.editingTarget.id : null;
    const switchedTab = activeTabIndex !== 0 && typeof onActivateTab === 'function';

    if (switchedTab) {
        onActivateTab(0);
    }

    const workspace = await waitForBlocklyWorkspace(ScratchBlocks, switchedTab ? 1500 : 250);
    if (!workspace) {
        if (switchedTab) {
            onActivateTab(activeTabIndex);
        }
        throw new Error(isRu ? 'Рабочая область блоков недоступна' : 'Block workspace is unavailable');
    }

    const targets = vm.runtime.targets.filter(t => t && t.isOriginal);
    const total = targets.length;

    const cleanupOpts = {
        removeHatless: options.removeHatless !== false,
        removeEmptyHats: options.removeEmptyHats !== false,
        removeUnusedLocals: options.removeUnusedLocals !== false,
        runCleanUpPlus: options.runCleanUpPlus !== false,
        longestRight: options.longestRight !== false
    };

    let anyVmDirectFix = false;

    try {
        for (let i = 0; i < targets.length; i++) {
            const target = targets[i];
            const blockCount = target.blocks && target.blocks._blocks ? Object.keys(target.blocks._blocks).length : 0;
            const varCount = target.variables ? Object.keys(target.variables).length : 0;

            summary.targetsProcessed++;
            if (typeof onProgress === 'function') {
                onProgress({
                    current: i + 1,
                    total,
                    targetName: typeof target.getName === 'function' ? target.getName() : target.id
                });
            }

            if (blockCount === 0 && varCount === 0) {
                continue;
            }

            await switchEditingTargetAndWait(vm, target.id);

            const res = cleanCurrentWorkspaceBlocks(Object.assign({
                workspace,
                vm,
                animateDust: target.id === originalTargetId
            }, cleanupOpts));
            flushBlocklyEvents(ScratchBlocks);
            await nextTick(20);

            const extra = cleanTargetVmLeftovers(target, vm.runtime, workspace, cleanupOpts);
            if (
                extra.hatlessRemoved > 0 ||
                extra.emptyHatsRemoved > 0 ||
                extra.varsRemoved > 0 ||
                extra.listsRemoved > 0
            ) {
                anyVmDirectFix = true;
            }

            const totalHatless = res.hatlessRemoved + extra.hatlessRemoved;
            const totalEmptyHats = res.emptyHatsRemoved + extra.emptyHatsRemoved;
            const totalVars = res.varsRemoved + extra.varsRemoved;
            const totalLists = res.listsRemoved + extra.listsRemoved;

            const targetChanged = (
                totalHatless > 0 ||
                totalEmptyHats > 0 ||
                res.orphansRemoved > 0 ||
                totalVars > 0 ||
                totalLists > 0 ||
                (cleanupOpts.runCleanUpPlus && blockCount > 0)
            );
            if (targetChanged) {
                summary.targetsModified++;
            }

            summary.hatlessRemoved += totalHatless;
            summary.emptyHatsRemoved += totalEmptyHats;
            summary.orphansRemoved += res.orphansRemoved;
            summary.varsRemoved += totalVars;
            summary.listsRemoved += totalLists;
        }
    } finally {
        if (originalTargetId && vm.runtime.getTargetById(originalTargetId)) {
            await switchEditingTargetAndWait(vm, originalTargetId);
        }
        if (anyVmDirectFix && typeof vm.emitWorkspaceUpdate === 'function') {
            vm.emitWorkspaceUpdate();
        }
        if (switchedTab) {
            onActivateTab(activeTabIndex);
        }
        if (typeof vm.emitTargetsUpdate === 'function') {
            vm.emitTargetsUpdate();
        }
        if (typeof vm.refreshWorkspace === 'function') {
            vm.refreshWorkspace();
        }
    }

    return summary;
};

export {
    isVmHatBlock,
    isBlocklyHatBlock,
    inspectTargetCodeCleanup,
    scanProjectCleanupStats,
    getOrderedTopBlockColumns,
    deleteUnusedLocalsSilently,
    layoutColumnsCleanUpPlus,
    cleanCurrentWorkspaceBlocks,
    cleanAllProjectTargets
};
