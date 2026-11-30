import JSZip from '@turbowarp/jszip';
import {Mp3Encoder} from '@breezystack/lamejs';

const textEncoder = new TextEncoder();

const CATEGORIES = [
    'costumes',
    'sounds',
    'code',
    'extensions',
    'variables'
];

const formatBytes = (bytes, isRu = false) => {
    const n = Number(bytes) || 0;
    if (n <= 0) return isRu ? '0 Б' : '0 B';
    if (n < 1024) return `${Math.round(n)} ${isRu ? 'Б' : 'B'}`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} ${isRu ? 'КБ' : 'KB'}`;
    return `${(n / (1024 * 1024)).toFixed(2)} ${isRu ? 'МБ' : 'MB'}`;
};

const formatDuration = seconds => {
    const s = Number(seconds) || 0;
    if (s <= 0) return '0.0s';
    if (s < 60) return `${s.toFixed(1)}s`;
    const mins = Math.floor(s / 60);
    const rem = Math.round(s % 60);
    return `${mins}:${String(rem).padStart(2, '0')}`;
};

const byteLen = str => textEncoder.encode(String(str || '')).length;

const toUint8Array = data => {
    if (!data) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof data === 'string') return textEncoder.encode(data);
    if (data.buffer instanceof ArrayBuffer) {
        return new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength || data.length || 0);
    }
    return new Uint8Array(0);
};

const getTargetDisplayName = (target, idx) => {
    if (!target) return `Sprite${idx}`;
    if (target.isStage) return 'Stage';
    if (typeof target.getName === 'function') return target.getName();
    if (target.sprite && target.sprite.name) return target.sprite.name;
    return `Sprite${idx}`;
};

const getCompressedFileSize = zipEntry => {
    if (!zipEntry) return 0;
    const data = zipEntry._data || {};
    if (typeof data.compressedSize === 'number' && data.compressedSize >= 0) {
        return data.compressedSize;
    }
    return 0;
};

const getUncompressedFileSize = (zipEntry, fallbackBytes = 0) => {
    if (!zipEntry) return fallbackBytes;
    const data = zipEntry._data || {};
    if (typeof data.uncompressedSize === 'number' && data.uncompressedSize >= 0) {
        return data.uncompressedSize;
    }
    return fallbackBytes;
};

const CORE_EXTENSIONS = new Set([
    'argument',
    'colour',
    'control',
    'data',
    'event',
    'looks',
    'math',
    'motion',
    'operator',
    'procedures',
    'sensing',
    'sound'
]);

const getExtensionIdForOpcode = opcode => {
    const op = String(opcode || '');
    const index = op.indexOf('_');
    if (index <= 0) return null;
    const prefix = op.substring(0, index).replace(/[^\w-]/g, '-');
    if (!prefix || CORE_EXTENSIONS.has(prefix)) return null;
    return prefix;
};

const isVmHatBlock = (runtime, vmBlock) => {
    if (!vmBlock) return false;
    if (runtime && typeof runtime.getIsHat === 'function' && runtime.getIsHat(vmBlock.opcode)) {
        return true;
    }
    return vmBlock.opcode === 'procedures_definition';
};

const collectTargetCodeUsage = (target, runtime) => {
    const blocksObj = (target && target.blocks && target.blocks._blocks) ? target.blocks._blocks : {};
    const blockIds = Object.keys(blocksObj);
    const scriptIds = (target && target.blocks && typeof target.blocks.getScripts === 'function') ?
        target.blocks.getScripts() :
        blockIds.filter(id => blocksObj[id] && blocksObj[id].topLevel);

    const usedCostumes = new Set();
    const usedBackdrops = new Set();
    const usedSounds = new Set();
    const usedVarIds = new Set();
    const usedExtIds = new Set();
    const soundCallSites = []; // {blockId, opcode, soundName, isDynamic}
    let hasDynamicCostumeSwitch = false;
    let hasDynamicBackdropSwitch = false;
    let hasDynamicSoundPlay = false;
    let hatlessCount = 0;
    let emptyHatCount = 0;

    for (const sid of scriptIds) {
        const b = blocksObj[sid];
        if (!b) continue;
        if (!isVmHatBlock(runtime, b)) {
            hatlessCount++;
        } else if (!b.next && b.opcode !== 'procedures_definition') {
            emptyHatCount++;
        }
    }

    for (const id of blockIds) {
        const b = blocksObj[id];
        if (!b) continue;

        const opcode = String(b.opcode || '');
        const extId = getExtensionIdForOpcode(opcode);
        if (extId) {
            usedExtIds.add(extId);
        }

        // Variable / list field references
        const fields = b.fields || {};
        if (fields.VARIABLE && fields.VARIABLE.id) {
            usedVarIds.add(fields.VARIABLE.id);
        }
        if (fields.LIST && fields.LIST.id) {
            usedVarIds.add(fields.LIST.id);
        }

        // Costume switching
        if (opcode === 'looks_switchcostumeto') {
            const inp = b.inputs && b.inputs.COSTUME;
            const refId = inp && inp.block;
            const refBlock = refId ? blocksObj[refId] : null;
            if (refBlock && refBlock.opcode === 'looks_costume' && refBlock.fields && refBlock.fields.COSTUME) {
                usedCostumes.add(refBlock.fields.COSTUME.value);
            } else {
                hasDynamicCostumeSwitch = true;
            }
        } else if (opcode === 'looks_nextcostume') {
            hasDynamicCostumeSwitch = true;
        } else if (opcode === 'looks_switchbackdropto' || opcode === 'looks_switchbackdroptoandwait') {
            const inp = b.inputs && b.inputs.BACKDROP;
            const refId = inp && inp.block;
            const refBlock = refId ? blocksObj[refId] : null;
            if (refBlock && refBlock.opcode === 'looks_backdrops' && refBlock.fields && refBlock.fields.BACKDROP) {
                usedBackdrops.add(refBlock.fields.BACKDROP.value);
            } else {
                hasDynamicBackdropSwitch = true;
            }
        } else if (opcode === 'looks_nextbackdrop') {
            hasDynamicBackdropSwitch = true;
        } else if (opcode === 'sound_play' || opcode === 'sound_playuntildone') {
            const inp = b.inputs && b.inputs.SOUND_MENU;
            const refId = inp && inp.block;
            const refBlock = refId ? blocksObj[refId] : null;
            const isStaticMenu = Boolean(
                refBlock &&
                refBlock.opcode === 'sound_sounds_menu' &&
                refBlock.fields &&
                refBlock.fields.SOUND_MENU &&
                (!inp.shadow || inp.block === inp.shadow)
            );
            if (isStaticMenu) {
                const sName = refBlock.fields.SOUND_MENU.value;
                usedSounds.add(sName);
                soundCallSites.push({
                    blockId: id,
                    opcode,
                    soundName: sName,
                    isDynamic: false
                });
            } else {
                hasDynamicSoundPlay = true;
                soundCallSites.push({
                    blockId: id,
                    opcode,
                    soundName: null,
                    isDynamic: true
                });
            }
        }
    }

    return {
        blockCount: blockIds.length,
        scriptCount: scriptIds.length,
        hatlessCount,
        emptyHatCount,
        usedCostumes,
        usedBackdrops,
        usedSounds,
        usedVarIds,
        usedExtIds,
        soundCallSites,
        hasDynamicCostumeSwitch,
        hasDynamicBackdropSwitch,
        hasDynamicSoundPlay
    };
};

const computeValueScore = ({
    savingsBytes,
    totalProjectBytes,
    effort = 'medium',
    bonus = 0
}) => {
    if (!savingsBytes || savingsBytes <= 0) return 0;
    const denom = Math.max(1024, totalProjectBytes || 1024);
    const pct = (savingsBytes / denom) * 100;
    const kb = Math.max(1, savingsBytes / 1024);
    const absScore = Math.log10(kb + 1) * 16; // ~16 at 10KB, ~32 at 100KB, ~48 at 1MB
    const pctScore = Math.min(45, pct * 1.45);
    let effortAdj = 0;
    if (effort === 'auto') effortAdj = 16;
    else if (effort === 'easy') effortAdj = 8;
    else if (effort === 'medium') effortAdj = 0;
    const raw = Math.round(Math.min(100, Math.max(5, absScore + pctScore + effortAdj + bonus)));
    return raw;
};

const getTierFromScore = score => {
    if (score >= 65) return 'high';
    if (score >= 35) return 'medium';
    return 'low';
};

const analyzeProjectResources = async (vm, isRu = false) => {
    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) {
        throw new Error(isRu ? 'Среда выполнения проекта недоступна' : 'Project runtime is unavailable');
    }

    let sb3Bytes = null;
    let zip = null;
    let projectJson = {};
    let projectJsonRawBytes = 0;
    let projectJsonCompressedBytes = 0;

    if (typeof vm.saveProjectSb3 === 'function') {
        sb3Bytes = await vm.saveProjectSb3('uint8array');
        zip = await JSZip.loadAsync(sb3Bytes);
        const pjFile = zip.file('project.json');
        if (pjFile) {
            const pjStr = await pjFile.async('string');
            projectJson = JSON.parse(pjStr);
            projectJsonRawBytes = byteLen(pjStr);
            projectJsonCompressedBytes = getCompressedFileSize(pjFile) || projectJsonRawBytes;
        }
    } else if (typeof vm.toJSON === 'function') {
        const pjStr = vm.toJSON();
        projectJson = JSON.parse(pjStr);
        projectJsonRawBytes = byteLen(pjStr);
        projectJsonCompressedBytes = projectJsonRawBytes;
    }

    const sb3TotalBytes = sb3Bytes ? sb3Bytes.length : projectJsonRawBytes;
    const jsonCompressionRatio = projectJsonRawBytes > 0 ?
        Math.min(1, Math.max(0.05, projectJsonCompressedBytes / projectJsonRawBytes)) :
        1;

    const runtime = vm.runtime;
    const targets = runtime.targets.filter(t => t && t.isOriginal);
    const jsonTargets = Array.isArray(projectJson.targets) ? projectJson.targets : [];

    // Analyze each target's usage in code first
    const targetUsageMap = new Map();
    const globalUsedVarIds = new Set();
    const globalUsedExtIds = new Set();
    const globalUsedBackdrops = new Set();
    let globalHasDynamicBackdrop = false;

    targets.forEach(target => {
        const usage = collectTargetCodeUsage(target, runtime);
        targetUsageMap.set(target.id, usage);
        usage.usedVarIds.forEach(vid => globalUsedVarIds.add(vid));
        usage.usedExtIds.forEach(eid => globalUsedExtIds.add(eid));
        usage.usedBackdrops.forEach(bName => globalUsedBackdrops.add(bName));
        if (usage.hasDynamicBackdropSwitch) {
            globalHasDynamicBackdrop = true;
        }
    });

    const costumeItems = [];
    const soundItems = [];
    const codeItems = [];
    const extensionItems = [];
    const variableItems = [];

    const costumeAssetUsageCount = new Map();
    const soundAssetUsageCount = new Map();

    // First pass to count shared asset references across targets
    targets.forEach(target => {
        const costumes = (target.sprite && Array.isArray(target.sprite.costumes)) ? target.sprite.costumes : [];
        costumes.forEach(c => {
            const md5ext = c.md5 || `${c.assetId}.${c.dataFormat || 'svg'}`;
            costumeAssetUsageCount.set(md5ext, (costumeAssetUsageCount.get(md5ext) || 0) + 1);
        });
        const sounds = (target.sprite && Array.isArray(target.sprite.sounds)) ? target.sprite.sounds : [];
        sounds.forEach(s => {
            const md5ext = s.md5 || `${s.assetId}.${s.dataFormat || 'wav'}`;
            soundAssetUsageCount.set(md5ext, (soundAssetUsageCount.get(md5ext) || 0) + 1);
        });
    });

    const uniqueCostumeFilesCounted = new Set();
    const uniqueSoundFilesCounted = new Set();

    let costumesRawTotal = 0;
    let costumesCompressedTotal = 0;
    let soundsRawTotal = 0;
    let soundsCompressedTotal = 0;
    let codeRawTotal = 0;
    let codeCompressedTotal = 0;
    let variablesRawTotal = 0;
    let variablesCompressedTotal = 0;
    let extensionsRawTotal = 0;
    let extensionsCompressedTotal = 0;

    // Inspect each target
    for (let idx = 0; idx < targets.length; idx++) {
        const target = targets[idx];
        const targetName = getTargetDisplayName(target, idx);
        const usage = targetUsageMap.get(target.id);
        const jt = jsonTargets.find(
            j => j && Boolean(j.isStage) === Boolean(target.isStage) && j.name === targetName
        ) || jsonTargets[idx] || {};

        // 1. Costumes
        const costumes = (target.sprite && Array.isArray(target.sprite.costumes)) ? target.sprite.costumes : [];
        for (let cIdx = 0; cIdx < costumes.length; cIdx++) {
            const costume = costumes[cIdx];
            const format = String(costume.dataFormat || 'svg').toLowerCase();
            const md5ext = costume.md5 || `${costume.assetId}.${format}`;
            const assetBytes = toUint8Array(costume.asset && costume.asset.data);
            const zipEntry = zip ? zip.file(md5ext) : null;
            const rawBytes = getUncompressedFileSize(zipEntry, assetBytes.length);
            const compressedBytes = getCompressedFileSize(zipEntry) || rawBytes;
            const shareCount = costumeAssetUsageCount.get(md5ext) || 1;
            const isFirstUnique = !uniqueCostumeFilesCounted.has(md5ext);
            if (isFirstUnique) {
                uniqueCostumeFilesCounted.add(md5ext);
                costumesRawTotal += rawBytes;
                costumesCompressedTotal += compressedBytes;
            }

            let hasEmbeddedRasterInSvg = false;
            if (format === 'svg' && assetBytes.length > 0 && assetBytes.length < 4 * 1024 * 1024) {
                const svgPreview = new TextDecoder().decode(assetBytes);
                if (/data:image\/(png|jpeg|jpg|bmp|webp)/i.test(svgPreview)) {
                    hasEmbeddedRasterInSvg = true;
                }
            }

            const isCurrent = target.currentCostume === cIdx;
            const isUsedInCode = target.isStage ?
                (globalUsedBackdrops.has(costume.name) || globalHasDynamicBackdrop) :
                (usage.usedCostumes.has(costume.name) || usage.hasDynamicCostumeSwitch);

            costumeItems.push({
                id: `costume:${target.id}:${cIdx}:${md5ext}`,
                category: 'costumes',
                name: costume.name || `costume-${cIdx + 1}`,
                targetId: target.id,
                targetName,
                isStage: Boolean(target.isStage),
                costumeIndex: cIdx,
                format,
                md5ext,
                assetId: costume.assetId,
                width: Array.isArray(costume.size) ? costume.size[0] : (costume.bitmapResolution ? null : null),
                height: Array.isArray(costume.size) ? costume.size[1] : null,
                bitmapResolution: costume.bitmapResolution || 1,
                rawBytes,
                compressedBytes,
                shareCount,
                isFirstUnique,
                hasEmbeddedRasterInSvg,
                isCurrent,
                isUsedInCode,
                isOnlyCostume: costumes.length <= 1
            });
        }

        // 2. Sounds
        const sounds = (target.sprite && Array.isArray(target.sprite.sounds)) ? target.sprite.sounds : [];
        for (let sIdx = 0; sIdx < sounds.length; sIdx++) {
            const sound = sounds[sIdx];
            const format = String(sound.dataFormat || 'wav').toLowerCase();
            const md5ext = sound.md5 || `${sound.assetId}.${format}`;
            const assetBytes = toUint8Array(sound.asset && sound.asset.data);
            const zipEntry = zip ? zip.file(md5ext) : null;
            const rawBytes = getUncompressedFileSize(zipEntry, assetBytes.length);
            const compressedBytes = getCompressedFileSize(zipEntry) || rawBytes;
            const shareCount = soundAssetUsageCount.get(md5ext) || 1;
            const isFirstUnique = !uniqueSoundFilesCounted.has(md5ext);
            if (isFirstUnique) {
                uniqueSoundFilesCounted.add(md5ext);
                soundsRawTotal += rawBytes;
                soundsCompressedTotal += compressedBytes;
            }

            const durationSec = (sound.rate && sound.sampleCount) ? (sound.sampleCount / sound.rate) : 0;
            const callsForSound = usage.soundCallSites.filter(cs => cs.soundName === sound.name);

            soundItems.push({
                id: `sound:${target.id}:${sIdx}:${md5ext}`,
                category: 'sounds',
                name: sound.name || `sound-${sIdx + 1}`,
                targetId: target.id,
                targetName,
                isStage: Boolean(target.isStage),
                soundIndex: sIdx,
                format,
                md5ext,
                assetId: sound.assetId,
                rate: sound.rate || 0,
                sampleCount: sound.sampleCount || 0,
                durationSec,
                rawBytes,
                compressedBytes,
                shareCount,
                isFirstUnique,
                callsCount: callsForSound.length,
                hasDynamicPlay: usage.hasDynamicSoundPlay,
                soundData: sound
            });
        }

        // 3. Code (blocks + comments) per target
        const blocksJsonStr = JSON.stringify(jt.blocks || (target.blocks && target.blocks._blocks) || {});
        const commentsJsonStr = JSON.stringify(jt.comments || target.comments || {});
        const codeRawBytes = byteLen(blocksJsonStr) + byteLen(commentsJsonStr);
        const codeCompBytes = Math.round(codeRawBytes * jsonCompressionRatio);
        codeRawTotal += codeRawBytes;
        codeCompressedTotal += codeCompBytes;

        codeItems.push({
            id: `code:${target.id}`,
            category: 'code',
            name: targetName,
            targetId: target.id,
            targetName,
            isStage: Boolean(target.isStage),
            blockCount: usage.blockCount,
            scriptCount: usage.scriptCount,
            hatlessCount: usage.hatlessCount,
            emptyHatCount: usage.emptyHatCount,
            rawBytes: codeRawBytes,
            compressedBytes: codeCompBytes
        });

        // 4. Variables & Lists initial values
        const jtVars = jt.variables || {};
        const jtLists = jt.lists || {};
        const vmVars = target.variables || {};

        const varIds = new Set([...Object.keys(jtVars), ...Object.keys(vmVars)]);
        for (const varId of varIds) {
            const vmVar = vmVars[varId];
            const isList = (vmVar && vmVar.type === 'list') || Object.prototype.hasOwnProperty.call(jtLists, varId);
            if (!isList && vmVar && vmVar.type === 'broadcast_msg') continue;
            if (!isList && Object.prototype.hasOwnProperty.call(jtVars, varId) === false && !vmVar) continue;

            if (!isList) {
                const entryJson = jtVars[varId] !== undefined ?
                    JSON.stringify({[varId]: jtVars[varId]}) :
                    JSON.stringify({[varId]: [vmVar.name, vmVar.value]});
                const rawBytes = byteLen(entryJson);
                const compressedBytes = Math.round(rawBytes * jsonCompressionRatio);
                variablesRawTotal += rawBytes;
                variablesCompressedTotal += compressedBytes;

                const val = jtVars[varId] ? jtVars[varId][1] : (vmVar ? vmVar.value : '');
                const valLen = typeof val === 'string' ? val.length : String(val ?? '').length;
                const isUsed = target.isStage ? globalUsedVarIds.has(varId) : usage.usedVarIds.has(varId);

                variableItems.push({
                    id: `var:${target.id}:${varId}`,
                    category: 'variables',
                    kind: 'variable',
                    varId,
                    name: (jtVars[varId] && jtVars[varId][0]) || (vmVar && vmVar.name) || varId,
                    targetId: target.id,
                    targetName,
                    isStage: Boolean(target.isStage),
                    isLocal: !target.isStage,
                    isCloud: Boolean(vmVar && vmVar.isCloud),
                    itemCount: null,
                    charLength: valLen,
                    rawBytes,
                    compressedBytes,
                    isUsed
                });
            }
        }

        const listIds = new Set([...Object.keys(jtLists), ...Object.keys(vmVars).filter(id => vmVars[id] && vmVars[id].type === 'list')]);
        for (const listId of listIds) {
            const vmVar = vmVars[listId];
            const entryJson = jtLists[listId] !== undefined ?
                JSON.stringify({[listId]: jtLists[listId]}) :
                JSON.stringify({[listId]: [vmVar.name, vmVar.value]});
            const rawBytes = byteLen(entryJson);
            const compressedBytes = Math.round(rawBytes * jsonCompressionRatio);
            variablesRawTotal += rawBytes;
            variablesCompressedTotal += compressedBytes;

            const arr = jtLists[listId] ? jtLists[listId][1] : (vmVar && Array.isArray(vmVar.value) ? vmVar.value : []);
            const itemCount = Array.isArray(arr) ? arr.length : 0;
            const isUsed = target.isStage ? globalUsedVarIds.has(listId) : usage.usedVarIds.has(listId);

            variableItems.push({
                id: `list:${target.id}:${listId}`,
                category: 'variables',
                kind: 'list',
                varId: listId,
                name: (jtLists[listId] && jtLists[listId][0]) || (vmVar && vmVar.name) || listId,
                targetId: target.id,
                targetName,
                isStage: Boolean(target.isStage),
                isLocal: !target.isStage,
                isCloud: false,
                itemCount,
                charLength: null,
                rawBytes,
                compressedBytes,
                isUsed
            });
        }
    }

    // 5. Extensions
    const extManager = runtime.vm && runtime.vm.extensionManager ? runtime.vm.extensionManager : vm.extensionManager;
    const managerUrls = extManager && typeof extManager.getExtensionURLs === 'function' ?
        extManager.getExtensionURLs() :
        {};
    const pjExtUrls = projectJson.extensionURLs && typeof projectJson.extensionURLs === 'object' ?
        projectJson.extensionURLs :
        {};
    const pjExtStorage = projectJson.extensionStorage && typeof projectJson.extensionStorage === 'object' ?
        projectJson.extensionStorage :
        {};
    const allExtIds = new Set();
    if (Array.isArray(projectJson.extensions)) {
        projectJson.extensions.forEach(id => allExtIds.add(id));
    }
    if (extManager && extManager._loadedExtensions && typeof extManager._loadedExtensions.keys === 'function') {
        for (const id of extManager._loadedExtensions.keys()) {
            allExtIds.add(id);
        }
    }
    Object.keys(pjExtUrls).forEach(id => allExtIds.add(id));

    for (const extId of allExtIds) {
        const extUrl = pjExtUrls[extId] || managerUrls[extId] || '';
        const storageObj = pjExtStorage[extId];
        const jsonPart = JSON.stringify({
            id: extId,
            url: extUrl || undefined,
            storage: storageObj || undefined
        });
        const rawBytes = byteLen(jsonPart);
        const compressedBytes = Math.round(rawBytes * jsonCompressionRatio);
        extensionsRawTotal += rawBytes;
        extensionsCompressedTotal += compressedBytes;

        const isUsedInCode = globalUsedExtIds.has(extId);
        extensionItems.push({
            id: `ext:${extId}`,
            category: 'extensions',
            extId,
            name: extId,
            isCustom: Boolean(extUrl),
            isDataUrl: typeof extUrl === 'string' && extUrl.startsWith('data:'),
            urlLength: typeof extUrl === 'string' ? extUrl.length : 0,
            hasStorage: Boolean(storageObj),
            isUsedInCode,
            rawBytes,
            compressedBytes
        });
    }

    // Sort all items descending by rawBytes (and compressedBytes)
    costumeItems.sort((a, b) => b.rawBytes - a.rawBytes);
    soundItems.sort((a, b) => b.rawBytes - a.rawBytes);
    codeItems.sort((a, b) => b.rawBytes - a.rawBytes);
    extensionItems.sort((a, b) => b.rawBytes - a.rawBytes);
    variableItems.sort((a, b) => b.rawBytes - a.rawBytes);

    const sumCategoriesRaw = costumesRawTotal + soundsRawTotal + codeRawTotal + extensionsRawTotal + variablesRawTotal;
    const sumCategoriesComp = costumesCompressedTotal + soundsCompressedTotal + codeCompressedTotal + extensionsCompressedTotal + variablesCompressedTotal;
    const totalRawBytes = Math.max(
        sumCategoriesRaw,
        projectJsonRawBytes + costumesRawTotal + soundsRawTotal
    );

    const categoryStats = {
        costumes: {
            key: 'costumes',
            count: costumeItems.length,
            uniqueCount: uniqueCostumeFilesCounted.size,
            rawBytes: costumesRawTotal,
            compressedBytes: costumesCompressedTotal,
            pctOfSb3: sb3TotalBytes > 0 ? (costumesCompressedTotal / sb3TotalBytes) * 100 : 0,
            pctOfRaw: totalRawBytes > 0 ? (costumesRawTotal / totalRawBytes) * 100 : 0
        },
        sounds: {
            key: 'sounds',
            count: soundItems.length,
            uniqueCount: uniqueSoundFilesCounted.size,
            rawBytes: soundsRawTotal,
            compressedBytes: soundsCompressedTotal,
            pctOfSb3: sb3TotalBytes > 0 ? (soundsCompressedTotal / sb3TotalBytes) * 100 : 0,
            pctOfRaw: totalRawBytes > 0 ? (soundsRawTotal / totalRawBytes) * 100 : 0
        },
        code: {
            key: 'code',
            count: codeItems.reduce((acc, item) => acc + item.blockCount, 0),
            targetCount: codeItems.length,
            rawBytes: codeRawTotal,
            compressedBytes: codeCompressedTotal,
            pctOfSb3: sb3TotalBytes > 0 ? (codeCompressedTotal / sb3TotalBytes) * 100 : 0,
            pctOfRaw: totalRawBytes > 0 ? (codeRawTotal / totalRawBytes) * 100 : 0
        },
        extensions: {
            key: 'extensions',
            count: extensionItems.length,
            rawBytes: extensionsRawTotal,
            compressedBytes: extensionsCompressedTotal,
            pctOfSb3: sb3TotalBytes > 0 ? (extensionsCompressedTotal / sb3TotalBytes) * 100 : 0,
            pctOfRaw: totalRawBytes > 0 ? (extensionsRawTotal / totalRawBytes) * 100 : 0
        },
        variables: {
            key: 'variables',
            count: variableItems.length,
            rawBytes: variablesRawTotal,
            compressedBytes: variablesCompressedTotal,
            pctOfSb3: sb3TotalBytes > 0 ? (variablesCompressedTotal / sb3TotalBytes) * 100 : 0,
            pctOfRaw: totalRawBytes > 0 ? (variablesRawTotal / totalRawBytes) * 100 : 0
        }
    };

    const metaOtherCompressed = Math.max(0, sb3TotalBytes - sumCategoriesComp);

    const analysis = {
        sb3TotalBytes,
        totalRawBytes,
        metaOtherCompressed,
        projectJsonRawBytes,
        projectJsonCompressedBytes,
        categoryStats,
        itemsByCategory: {
            costumes: costumeItems,
            sounds: soundItems,
            code: codeItems,
            extensions: extensionItems,
            variables: variableItems
        },
        recommendations: [],
        potentialSavingsBytes: 0,
        healthScore: 100
    };

    analysis.recommendations = buildOptimizationRecommendations(analysis, vm, isRu);
    analysis.potentialSavingsBytes = analysis.recommendations.reduce(
        (acc, rec) => acc + (rec.excludeFromTotalSavings ? 0 : (rec.estimatedSavingsBytes || 0)),
        0
    );
    const cappedSavings = Math.min(sb3TotalBytes, analysis.potentialSavingsBytes);
    const wasteRatio = sb3TotalBytes > 0 ? (cappedSavings / sb3TotalBytes) : 0;
    const highCount = analysis.recommendations.filter(r => r.valueTier === 'high').length;
    analysis.healthScore = Math.max(
        10,
        Math.min(100, Math.round(100 - (wasteRatio * 65) - (highCount * 6)))
    );

    return analysis;
};

const buildOptimizationRecommendations = (analysis, vm, isRu = false) => {
    const recs = [];
    const totalBytes = Math.max(1, analysis.sb3TotalBytes || analysis.totalRawBytes);
    const {costumes, sounds, code, extensions, variables} = analysis.itemsByCategory;

    // 1. Duplicate / multi-sprite heavy sounds -> move single copy to Stage & trigger via broadcasts
    const soundsByKey = new Map();
    for (const s of sounds) {
        // Group by md5ext OR by normalized name + close duration/format (catches re-imported copies!)
        const durBucket = Math.round((s.durationSec || 0) * 10);
        const fuzzyKey = `name:${String(s.name || '').trim().toLowerCase()}|${s.format}|${durBucket}`;
        if (!soundsByKey.has(s.md5ext)) {
            soundsByKey.set(s.md5ext, {key: s.md5ext, exactMd5: true, items: []});
        }
        soundsByKey.get(s.md5ext).items.push(s);

        if (!soundsByKey.has(fuzzyKey)) {
            soundsByKey.set(fuzzyKey, {key: fuzzyKey, exactMd5: false, items: []});
        }
        soundsByKey.get(fuzzyKey).items.push(s);
    }

    const handledSoundIds = new Set();
    for (const group of soundsByKey.values()) {
        if (group.items.length < 2) continue;
        // Deduplicate same sound entry if matched both exact & fuzzy
        const distinctTargets = new Set(group.items.map(i => i.targetId));
        if (distinctTargets.size < 2) continue;
        if (group.items.some(i => handledSoundIds.has(i.id))) continue;

        const maxItem = group.items.reduce((a, b) => (a.rawBytes >= b.rawBytes ? a : b));
        if (maxItem.rawBytes < 24 * 1024) continue; // ignore tiny sounds < 24 KB

        group.items.forEach(i => handledSoundIds.add(i.id));

        const uniqueMd5s = new Set(group.items.map(i => i.md5ext));
        const hasDifferentMd5Copies = uniqueMd5s.size > 1;
        // If different md5s exist, saving eliminates full duplicate compressed copies from .sb3!
        // If same md5, saving reduces RAM decoding + .sprite3 size + project clutter.
        const extraItems = group.items.filter(i => i !== maxItem);
        const savingsBytes = hasDifferentMd5Copies ?
            extraItems.reduce((acc, i) => acc + i.compressedBytes, 0) :
            Math.round(extraItems.reduce((acc, i) => acc + i.rawBytes, 0) * 0.65);

        const anyDynamic = group.items.some(i => i.hasDynamicPlay);
        const spriteNames = Array.from(new Set(group.items.map(i => i.targetName))).join(', ');
        const score = computeValueScore({
            savingsBytes,
            totalProjectBytes: totalBytes,
            effort: anyDynamic ? 'easy' : 'auto',
            bonus: hasDifferentMd5Copies ? 14 : 4
        });

        recs.push({
            id: `rec:sound-dedupe:${group.key}`,
            kind: 'dedupe-sound-broadcast',
            category: 'sounds',
            valueScore: score,
            valueTier: getTierFromScore(score),
            effort: anyDynamic ? 'easy' : 'auto',
            estimatedSavingsBytes: savingsBytes,
            title: isRu ?
                `Объединить дубликаты звука «${maxItem.name}» через сообщения (${group.items.length} копий)` :
                `Consolidate duplicate sound "${maxItem.name}" via broadcasts (${group.items.length} copies)`,
            description: isRu ?
                `Звук «${maxItem.name}» (${formatBytes(maxItem.rawBytes, true)}) найден сразу в ${group.items.length} местах (${spriteNames}). ${hasDifferentMd5Copies ? 'В файле проекта хранится несколько отдельных аудиокопий.' : 'Несколько копий загружают память и утяжеляют экспорт спрайтов.'}` :
                `Sound "${maxItem.name}" (${formatBytes(maxItem.rawBytes, false)}) appears ${group.items.length} times (${spriteNames}). ${hasDifferentMd5Copies ? 'Multiple separate audio copies are stored inside the .sb3.' : 'Duplicate entries increase memory use and sprite export size.'}`,
            actionHint: isRu ?
                `Оставить одну копию на Сцене, а из спрайтов запускать её через «передать сообщение [🔊 ${maxItem.name}]».` :
                `Keep one copy on Stage and trigger it from sprites using "broadcast [🔊 ${maxItem.name}]".`,
            canAutoApply: !anyDynamic,
            actionType: anyDynamic ? 'goto-sound' : 'dedupe-sound-broadcast',
            actionLabel: isRu ?
                (anyDynamic ? 'Перейти к звуку' : 'Убрать копии и заменить на сообщения') :
                (anyDynamic ? 'Inspect sound' : 'Deduplicate via broadcasts'),
            payload: {
                soundItems: group.items,
                primarySound: maxItem
            }
        });
    }

    // 2. Unused sounds (> 16 KB)
    for (const s of sounds) {
        if (s.callsCount === 0 && !s.hasDynamicPlay && s.rawBytes >= 16 * 1024) {
            const savingsBytes = s.shareCount <= 1 ? s.compressedBytes : Math.round(s.rawBytes * 0.25);
            const score = computeValueScore({
                savingsBytes,
                totalProjectBytes: totalBytes,
                effort: 'auto',
                bonus: 10
            });
            recs.push({
                id: `rec:unused-sound:${s.id}`,
                kind: 'unused-sound',
                category: 'sounds',
                valueScore: score,
                valueTier: getTierFromScore(score),
                effort: 'auto',
                estimatedSavingsBytes: savingsBytes,
                title: isRu ?
                    `Неиспользуемый звук «${s.name}» в «${s.targetName}»` :
                    `Unused sound "${s.name}" in "${s.targetName}"`,
                description: isRu ?
                    `Звук (${formatBytes(s.compressedBytes, true)} в .sb3, ${formatDuration(s.durationSec)}) ни разу не вызывается в блоках этого спрайта.` :
                    `Sound (${formatBytes(s.compressedBytes, false)} in .sb3, ${formatDuration(s.durationSec)}) is never played by blocks in this sprite.`,
                actionHint: isRu ?
                    'Удалите лишний звук, если он не запускается динамически по имени.' :
                    'Delete this unused sound if it is not referenced dynamically by name.',
                canAutoApply: true,
                actionType: 'delete-sound',
                actionLabel: isRu ? 'Удалить звук' : 'Delete sound',
                payload: {targetId: s.targetId, soundIndex: s.soundIndex, soundName: s.name}
            });
        }
    }

    // 2b. Bulk unused sounds suggestion when there are multiple unused sounds
    const allUnusedSounds = sounds.filter(s => s.callsCount === 0 && !s.hasDynamicPlay);
    const largeUnusedSounds = allUnusedSounds.filter(s => s.rawBytes >= 16 * 1024);
    if (largeUnusedSounds.length >= 2 || allUnusedSounds.length >= 3) {
        const unusedByMd5 = new Map();
        for (const s of allUnusedSounds) {
            if (!unusedByMd5.has(s.md5ext)) unusedByMd5.set(s.md5ext, []);
            unusedByMd5.get(s.md5ext).push(s);
        }
        let bulkUnusedSavings = 0;
        for (const group of unusedByMd5.values()) {
            const sample = group[0];
            if (group.length >= (sample.shareCount || 1)) {
                bulkUnusedSavings += sample.compressedBytes;
            } else {
                bulkUnusedSavings += Math.round(sample.rawBytes * 0.25 * group.length);
            }
        }
        const bulkTargetCount = new Set(allUnusedSounds.map(s => s.targetId)).size;
        const bulkUnusedScore = computeValueScore({
            savingsBytes: Math.max(bulkUnusedSavings, 2048),
            totalProjectBytes: totalBytes,
            effort: 'auto',
            bonus: 18
        });
        recs.push({
            id: 'rec:delete-all-unused-sounds',
            kind: 'bulk-unused-sounds',
            category: 'sounds',
            valueScore: bulkUnusedScore,
            valueTier: getTierFromScore(bulkUnusedScore),
            effort: 'auto',
            estimatedSavingsBytes: bulkUnusedSavings,
            excludeFromTotalSavings: largeUnusedSounds.length > 0,
            title: isRu ?
                `Удалить все неиспользуемые звуки сразу (${allUnusedSounds.length} шт., ~${formatBytes(bulkUnusedSavings, true)})` :
                `Delete all unused sounds at once (${allUnusedSounds.length} sounds, ~${formatBytes(bulkUnusedSavings, false)})`,
            description: isRu ?
                `В ${bulkTargetCount} спрайт(ах) накопилось ${allUnusedSounds.length} неиспользуемых звуков без прямых вызовов в коде. Можно очистить их все в один клик вместо удаления по одному.` :
                `Found ${allUnusedSounds.length} unused sounds across ${bulkTargetCount} sprite(s) with no block calls. Remove all of them in one click instead of deleting one by one.`,
            actionHint: isRu ?
                'Спрайты, где звук выбирается динамически (по переменной или выражению), автоматически исключены для безопасности.' :
                'Sprites that play sounds dynamically by variable or expression are automatically excluded for safety.',
            canAutoApply: true,
            actionType: 'delete-all-unused-sounds',
            actionLabel: isRu ?
                `🗑️ Удалить все неиспользуемые (${allUnusedSounds.length})` :
                `🗑️ Delete all unused (${allUnusedSounds.length})`,
            payload: {
                items: allUnusedSounds.map(s => ({
                    targetId: s.targetId,
                    soundIndex: s.soundIndex,
                    soundName: s.name,
                    md5ext: s.md5ext,
                    compressedBytes: s.compressedBytes
                }))
            }
        });
    }

    // 3. Heavy uncompressed WAV sounds (> 40 KB) -> 1-click MP3 conversion
    const seenWavMd5 = new Set();
    const heavyWavSounds = [];
    const seenAnyWavMd5 = new Set();
    const allSizableWavSounds = [];
    for (const s of sounds) {
        if (s.format !== 'wav') continue;
        if (s.rawBytes >= 8 * 1024 && !seenAnyWavMd5.has(s.md5ext)) {
            seenAnyWavMd5.add(s.md5ext);
            allSizableWavSounds.push(s);
        }
        if (s.rawBytes < 40 * 1024 || seenWavMd5.has(s.md5ext)) continue;
        seenWavMd5.add(s.md5ext);
        heavyWavSounds.push(s);
        const estSavings = Math.round(s.compressedBytes * 0.78);
        const score = computeValueScore({
            savingsBytes: estSavings,
            totalProjectBytes: totalBytes,
            effort: 'auto',
            bonus: 8
        });
        recs.push({
            id: `rec:heavy-wav:${s.id}`,
            kind: 'heavy-wav-sound',
            category: 'sounds',
            valueScore: score,
            valueTier: getTierFromScore(score),
            effort: 'auto',
            estimatedSavingsBytes: estSavings,
            title: isRu ?
                `Конвертировать тяжёлый WAV-звук «${s.name}» в MP3 (${formatBytes(s.compressedBytes, true)})` :
                `Convert heavy WAV sound "${s.name}" to MP3 (${formatBytes(s.compressedBytes, false)})`,
            description: isRu ?
                `Несжатый WAV (${s.rate || 44100} Гц, ${formatDuration(s.durationSec)}) занимает много места в .sb3. Перекодирование в MP3 (128 кбит/с) обычно сжимает такой звук в 5–11 раз без заметной потери качества.` :
                `Uncompressed WAV (${s.rate || 44100} Hz, ${formatDuration(s.durationSec)}) takes significant space in .sb3. Converting to MP3 (128 kbps) typically shrinks it 5–11x with minimal quality loss.`,
            actionHint: isRu ?
                'Нажмите «Конвертировать в MP3», чтобы сразу сжать звук и заменить его в проекте без изменения имени и блоков.' :
                'Click "Convert to MP3" to compress the sound in place without breaking any blocks.',
            canAutoApply: true,
            actionType: 'convert-sound-to-mp3',
            actionLabel: isRu ? '🎵 Конвертировать в MP3' : '🎵 Convert to MP3',
            payload: {targetId: s.targetId, soundIndex: s.soundIndex, soundName: s.name, md5ext: s.md5ext}
        });
    }

    // 3b. Bulk WAV -> MP3 compression when multiple heavy WAV sounds exist
    const allSizableWavCompressed = allSizableWavSounds.reduce((acc, s) => acc + s.compressedBytes, 0);
    const bulkWavSounds = heavyWavSounds.length >= 2 ?
        heavyWavSounds :
        (allSizableWavSounds.length >= 3 && allSizableWavCompressed >= 60 * 1024 ? allSizableWavSounds : []);
    if (bulkWavSounds.length >= 2) {
        const bulkWavMd5Set = new Set(bulkWavSounds.map(s => s.md5ext));
        const bulkWavCompressed = bulkWavSounds.reduce((acc, s) => acc + s.compressedBytes, 0);
        const bulkWavEstSavings = Math.round(bulkWavCompressed * 0.78);
        const totalAffectedEntries = sounds.filter(s => bulkWavMd5Set.has(s.md5ext)).length;
        const bulkWavScore = computeValueScore({
            savingsBytes: bulkWavEstSavings,
            totalProjectBytes: totalBytes,
            effort: 'auto',
            bonus: 16
        });
        recs.push({
            id: 'rec:convert-all-wav-to-mp3',
            kind: 'bulk-heavy-wav-sounds',
            category: 'sounds',
            valueScore: bulkWavScore,
            valueTier: getTierFromScore(bulkWavScore),
            effort: 'auto',
            estimatedSavingsBytes: bulkWavEstSavings,
            excludeFromTotalSavings: heavyWavSounds.length > 0,
            title: isRu ?
                `Сжать все тяжёлые WAV-звуки в MP3 сразу (${bulkWavSounds.length} шт., ${formatBytes(bulkWavCompressed, true)})` :
                `Compress all heavy WAV sounds to MP3 at once (${bulkWavSounds.length} sounds, ${formatBytes(bulkWavCompressed, false)})`,
            description: isRu ?
                `В проекте найдено ${bulkWavSounds.length} тяжёлых несжатых WAV-звуков${totalAffectedEntries > bulkWavSounds.length ? ` (${totalAffectedEntries} записей в спрайтах)` : ''}. Массовое сжатие в MP3 (128 кбит/с) перекодирует их все за один раз без поломки блоков.` :
                `Found ${bulkWavSounds.length} heavy uncompressed WAV sounds${totalAffectedEntries > bulkWavSounds.length ? ` (${totalAffectedEntries} sprite entries)` : ''}. Bulk-encoding to MP3 (128 kbps) compresses all of them at once without breaking any blocks.`,
            actionHint: isRu ?
                'Нажмите «Сжать все в MP3», чтобы сразу сжать все тяжёлые WAV-звуки проекта.' :
                'Click "Compress all to MP3" to encode every heavy WAV sound in the project at once.',
            canAutoApply: true,
            actionType: 'convert-all-sounds-to-mp3',
            actionLabel: isRu ?
                `🎵 Сжать все в MP3 (${bulkWavSounds.length})` :
                `🎵 Compress all to MP3 (${bulkWavSounds.length})`,
            payload: {
                items: bulkWavSounds.map(s => ({
                    targetId: s.targetId,
                    soundIndex: s.soundIndex,
                    soundName: s.name,
                    md5ext: s.md5ext
                }))
            }
        });
    }

    // 4. Heavy raster costumes -> suggest redrawing in SVG or downscaling
    const seenCostumeMd5 = new Set();
    for (const c of costumes) {
        if (seenCostumeMd5.has(c.md5ext)) continue;
        seenCostumeMd5.add(c.md5ext);

        if (c.format === 'svg' && c.hasEmbeddedRasterInSvg && c.compressedBytes >= 40 * 1024) {
            const estSavings = Math.round(c.compressedBytes * 0.78);
            const score = computeValueScore({
                savingsBytes: estSavings,
                totalProjectBytes: totalBytes,
                effort: 'medium',
                bonus: 8
            });
            recs.push({
                id: `rec:svg-embedded-raster:${c.id}`,
                kind: 'svg-embedded-raster',
                category: 'costumes',
                valueScore: score,
                valueTier: getTierFromScore(score),
                effort: 'medium',
                estimatedSavingsBytes: estSavings,
                title: isRu ?
                    `Растр внутри SVG-костюма «${c.name}» (${formatBytes(c.compressedBytes, true)})` :
                    `Embedded raster inside SVG "${c.name}" (${formatBytes(c.compressedBytes, false)})`,
                description: isRu ?
                    `Костюм «${c.name}» в «${c.targetName}» числится как SVG, но внутри зашита растровое изображение base64. Из-за этого он весит как тяжёлый PNG.` :
                    `Costume "${c.name}" in "${c.targetName}" is an SVG file containing an embedded base64 bitmap image.`,
                actionHint: isRu ?
                    'Перерисуйте простые элементы в настоящий вектор SVG или удалите скрытый растровый слой.' :
                    'Redraw simple shapes as pure vector paths or remove the embedded bitmap layer.',
                canAutoApply: false,
                actionType: 'goto-costume',
                actionLabel: isRu ? 'Открыть костюм' : 'Open costume',
                payload: {targetId: c.targetId, costumeIndex: c.costumeIndex}
            });
        } else if (c.format !== 'svg' && c.compressedBytes >= 60 * 1024) {
            const estSavings = Math.round(c.compressedBytes * 0.75);
            const score = computeValueScore({
                savingsBytes: estSavings,
                totalProjectBytes: totalBytes,
                effort: 'medium'
            });
            recs.push({
                id: `rec:raster-to-svg:${c.id}`,
                kind: 'raster-to-svg',
                category: 'costumes',
                valueScore: score,
                valueTier: getTierFromScore(score),
                effort: 'medium',
                estimatedSavingsBytes: estSavings,
                title: isRu ?
                    `Перерисовать растровый костюм «${c.name}» в SVG (${formatBytes(c.compressedBytes, true)})` :
                    `Redraw raster costume "${c.name}" as SVG (${formatBytes(c.compressedBytes, false)})`,
                description: isRu ?
                    `Растровый костюм (${c.format.toUpperCase()}) в «${c.targetName}» занимает ${formatBytes(c.compressedBytes, true)}. Векторный SVG для фигур, текста и интерфейса обычно весит в 10–30 раз меньше и масштабируется без пикселизации.` :
                    `Bitmap costume (${c.format.toUpperCase()}) in "${c.targetName}" takes ${formatBytes(c.compressedBytes, false)}. Redrawing clean shapes/UI in vector SVG typically saves 75–95%.`,
                actionHint: isRu ?
                    'Откройте костюм в редакторе, нажмите «Конвертировать в вектор» и перерисуйте векторными фигурами (или уменьшите разрешение картинки).' :
                    'Open the costume, switch to vector mode to redraw shapes, or downscale the bitmap.',
                canAutoApply: false,
                actionType: 'goto-costume',
                actionLabel: isRu ? 'Перейти к костюму' : 'Open costume',
                payload: {targetId: c.targetId, costumeIndex: c.costumeIndex}
            });
        } else if (c.format === 'svg' && c.compressedBytes >= 90 * 1024) {
            const estSavings = Math.round(c.compressedBytes * 0.5);
            const score = computeValueScore({
                savingsBytes: estSavings,
                totalProjectBytes: totalBytes,
                effort: 'medium'
            });
            recs.push({
                id: `rec:heavy-svg:${c.id}`,
                kind: 'heavy-svg-costume',
                category: 'costumes',
                valueScore: score,
                valueTier: getTierFromScore(score),
                effort: 'medium',
                estimatedSavingsBytes: estSavings,
                title: isRu ?
                    `Перегруженный SVG-костюм «${c.name}» (${formatBytes(c.compressedBytes, true)})` :
                    `Complex SVG costume "${c.name}" (${formatBytes(c.compressedBytes, false)})`,
                description: isRu ?
                    `Векторный костюм в «${c.targetName}» содержит слишком много узлов/контуров (часто после автотрассировки).` :
                    `Vector costume in "${c.targetName}" has excessive path/node complexity (often from auto-tracing).`,
                actionHint: isRu ?
                    'Упростите кривые и объедините повторяющиеся контуры в редакторе костюмов.' :
                    'Simplify paths or merge redundant shapes in the costume editor.',
                canAutoApply: false,
                actionType: 'goto-costume',
                actionLabel: isRu ? 'Перейти к костюму' : 'Open costume',
                payload: {targetId: c.targetId, costumeIndex: c.costumeIndex}
            });
        }
    }

    // 5. Heavy initial variables & lists (> 4 KB raw)
    for (const v of variables) {
        if (v.rawBytes < 4 * 1024) continue;
        const estSavings = Math.round(v.compressedBytes * (v.isUsed ? 0.85 : 0.98));
        const score = computeValueScore({
            savingsBytes: estSavings,
            totalProjectBytes: totalBytes,
            effort: v.isUsed ? 'easy' : 'auto',
            bonus: v.isUsed ? 4 : 14
        });
        const kindLabel = v.kind === 'list' ?
            (isRu ? `список (${v.itemCount} элем.)` : `list (${v.itemCount} items)`) :
            (isRu ? `переменная (${v.charLength} симв.)` : `variable (${v.charLength} chars)`);
        recs.push({
            id: `rec:heavy-var:${v.id}`,
            kind: v.kind === 'list' ? 'heavy-initial-list' : 'heavy-initial-var',
            category: 'variables',
            valueScore: score,
            valueTier: getTierFromScore(score),
            effort: v.isUsed ? 'easy' : 'auto',
            estimatedSavingsBytes: estSavings,
            title: isRu ?
                `Тяжёлые начальные данные: ${kindLabel} «${v.name}» (${formatBytes(v.rawBytes, true)})` :
                `Heavy initial data: ${kindLabel} "${v.name}" (${formatBytes(v.rawBytes, false)})`,
            description: isRu ?
                `В «${v.targetName}» сохранено ${formatBytes(v.rawBytes, true)} текста/данных (${formatBytes(v.compressedBytes, true)} в .sb3)${v.isUsed ? '' : ', причём переменная/список не используется ни в одном блоке'}.` :
                `Stores ${formatBytes(v.rawBytes, false)} in "${v.targetName}" (${formatBytes(v.compressedBytes, false)} in .sb3)${v.isUsed ? '' : ' and is never referenced by any block'}.`,
            actionHint: isRu ?
                (v.isUsed ?
                    'Очистите временные/кэш-данные перед сохранением и генерируйте их при запуске по зелёному флажку.' :
                    'Удалите неиспользуемую переменную/список или очистите начальное значение.') :
                (v.isUsed ?
                    'Clear temporary/cached data before saving and rebuild it on green flag.' :
                    'Delete the unused variable/list or clear its initial value.'),
            canAutoApply: true,
            actionType: v.isUsed ? 'clear-initial-value' : 'delete-unused-variable',
            actionLabel: isRu ?
                (v.isUsed ? 'Очистить начальное значение' : 'Удалить неиспользуемую') :
                (v.isUsed ? 'Clear initial value' : 'Delete unused'),
            payload: {targetId: v.targetId, varId: v.varId, isUsed: v.isUsed, kind: v.kind}
        });
    }

    // 6. Extensions (unused -> 1-click remove; used -> inspect & remove with workarounds)
    for (const ext of extensions) {
        if (!ext.isUsedInCode) {
            const estSavings = Math.max(ext.compressedBytes, 512);
            const score = computeValueScore({
                savingsBytes: estSavings,
                totalProjectBytes: totalBytes,
                effort: 'auto',
                bonus: ext.isCustom ? 12 : 4
            });
            recs.push({
                id: `rec:unused-ext:${ext.id}`,
                kind: 'unused-extension',
                category: 'extensions',
                valueScore: score,
                valueTier: getTierFromScore(score),
                effort: 'auto',
                estimatedSavingsBytes: ext.compressedBytes,
                title: isRu ?
                    `Неиспользуемое расширение «${ext.extId}»` :
                    `Unused extension "${ext.extId}"`,
                description: isRu ?
                    `Расширение подключено к проекту${ext.isCustom ? ` (${formatBytes(ext.rawBytes, true)} метаданных/URL)` : ''}, но ни один его блок не используется в коде.` :
                    `Extension is loaded in the project${ext.isCustom ? ` (${formatBytes(ext.rawBytes, false)} metadata/URL)` : ''}, but none of its blocks are used.`,
                actionHint: isRu ?
                    'Отключите неиспользуемое расширение, чтобы ускорить загрузку проекта и уменьшить project.json.' :
                    'Remove unused extension to speed up project load and shrink project.json.',
                canAutoApply: true,
                actionType: 'remove-unused-extension',
                actionLabel: isRu ? 'Убрать расширение' : 'Remove extension',
                payload: {extId: ext.extId}
            });
        } else {
            const usageInspect = vm ? inspectExtensionUsage(vm, ext.extId, isRu) : {totalCount: 0, targetCount: 0};
            const estSavings = Math.max(ext.compressedBytes, 512) + (usageInspect.totalCount * 160);
            const score = computeValueScore({
                savingsBytes: estSavings,
                totalProjectBytes: totalBytes,
                effort: 'medium',
                bonus: ext.isCustom ? 4 : -4
            });
            recs.push({
                id: `rec:used-ext:${ext.id}`,
                kind: 'used-extension',
                category: 'extensions',
                valueScore: score,
                valueTier: getTierFromScore(score),
                effort: 'medium',
                estimatedSavingsBytes: ext.compressedBytes,
                title: isRu ?
                    `Удалить расширение «${ext.extId}» (${usageInspect.totalCount} использований)` :
                    `Remove extension "${ext.extId}" (${usageInspect.totalCount} usages)`,
                description: isRu ?
                    `Используется в ${usageInspect.targetCount} спрайт(ах), блоков: ${usageInspect.totalCount}. Можно посмотреть все места в коде, заменить их обходным путём и удалить расширение.` :
                    `Used across ${usageInspect.targetCount} sprite(s) (${usageInspect.totalCount} blocks). Inspect every usage to recreate via workarounds and remove the extension.`,
                actionHint: isRu ?
                    'Откройте список всех использований и подсказки по обходному пути, чтобы безопасно убрать расширение.' :
                    'Inspect all block usages and workaround tips to safely remove this extension.',
                canAutoApply: false,
                actionType: 'inspect-extension',
                actionLabel: isRu ? 'Удалить расширение...' : 'Remove extension...',
                payload: {extId: ext.extId}
            });
        }
    }

    // 7. Code cleanup opportunities (hatless / empty hats)
    const dirtyTargets = code.filter(c => c.hatlessCount > 0 || c.emptyHatCount > 0);
    if (dirtyTargets.length > 0) {
        const totalHatless = dirtyTargets.reduce((a, c) => a + c.hatlessCount, 0);
        const totalEmpty = dirtyTargets.reduce((a, c) => a + c.emptyHatCount, 0);
        const estBytes = (totalHatless * 450) + (totalEmpty * 180);
        const score = computeValueScore({
            savingsBytes: estBytes,
            totalProjectBytes: totalBytes,
            effort: 'easy',
            bonus: 8
        });
        recs.push({
            id: 'rec:unused-code',
            kind: 'unused-code',
            category: 'code',
            valueScore: score,
            valueTier: getTierFromScore(score),
            effort: 'easy',
            estimatedSavingsBytes: estBytes,
            title: isRu ?
                `Мёртвый/отключённый код (${totalHatless} бесшапочных, ${totalEmpty} пустых шапок)` :
                `Dead/disconnected code (${totalHatless} hatless, ${totalEmpty} empty hats)`,
            description: isRu ?
                `Найдено ${dirtyTargets.length} спрайт(ов) с отключёнными стеками и пустыми шапками, которые никогда не запускаются.` :
                `Found ${dirtyTargets.length} sprite(s) with disconnected stacks or empty hat blocks that never run.`,
            actionHint: isRu ?
                'Используйте «Очистка кода (все спрайты)» для безопасного удаления отключённых блоков.' :
                'Use "Clean up code (all sprites)" to safely remove disconnected blocks.',
            canAutoApply: false,
            actionType: 'open-cleanup',
            actionLabel: isRu ? 'Открыть очистку кода' : 'Open code cleanup',
            payload: {targetId: dirtyTargets[0].targetId}
        });
    }

    recs.sort((a, b) => {
        if (b.valueScore !== a.valueScore) return b.valueScore - a.valueScore;
        return (b.estimatedSavingsBytes || 0) - (a.estimatedSavingsBytes || 0);
    });

    return recs;
};

const makeBlockId = prefix => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const ensureBroadcastOnStage = (stage, msgName) => {
    const vars = stage.variables || {};
    for (const id of Object.keys(vars)) {
        const v = vars[id];
        if (v && v.type === 'broadcast_msg' && v.name === msgName) {
            return {id, name: v.name};
        }
    }
    const id = makeBlockId('bcast');
    if (typeof stage.createVariable === 'function') {
        stage.createVariable(id, msgName, 'broadcast_msg', false);
    } else {
        stage.variables[id] = {
            id,
            name: msgName,
            type: 'broadcast_msg',
            isCloud: false
        };
    }
    return {id, name: msgName};
};

const getNextStageScriptPosition = stage => {
    const blocksObj = (stage && stage.blocks && stage.blocks._blocks) ? stage.blocks._blocks : {};
    let maxY = 40;
    for (const id of Object.keys(blocksObj)) {
        const b = blocksObj[id];
        if (b && b.topLevel && typeof b.y === 'number') {
            maxY = Math.max(maxY, b.y + 130);
        }
    }
    return {x: 48, y: maxY};
};

const createStageSoundReceiver = (stage, msg, stageSoundName, isWait) => {
    const pos = getNextStageScriptPosition(stage);
    const hatId = makeBlockId('uli_hat');
    const playId = makeBlockId('uli_play');
    const menuId = makeBlockId('uli_smenu');

    stage.blocks.createBlock({
        id: hatId,
        opcode: 'event_whenbroadcastreceived',
        inputs: {},
        fields: {
            BROADCAST_OPTION: {
                name: 'BROADCAST_OPTION',
                id: msg.id,
                value: msg.name,
                variableType: 'broadcast_msg'
            }
        },
        next: playId,
        topLevel: true,
        parent: null,
        shadow: false,
        x: pos.x,
        y: pos.y
    });

    stage.blocks.createBlock({
        id: playId,
        opcode: isWait ? 'sound_playuntildone' : 'sound_play',
        inputs: {
            SOUND_MENU: {
                name: 'SOUND_MENU',
                block: menuId,
                shadow: menuId
            }
        },
        fields: {},
        next: null,
        topLevel: false,
        parent: hatId,
        shadow: false
    });

    stage.blocks.createBlock({
        id: menuId,
        opcode: 'sound_sounds_menu',
        inputs: {},
        fields: {
            SOUND_MENU: {
                name: 'SOUND_MENU',
                value: stageSoundName
            }
        },
        next: null,
        topLevel: false,
        parent: playId,
        shadow: true
    });
};

const applySoundBroadcastDedupe = async (vm, recommendation) => {
    const {soundItems, primarySound} = recommendation.payload;
    if (!vm || !vm.runtime || !Array.isArray(soundItems) || !primarySound) {
        return false;
    }

    const stage = typeof vm.runtime.getTargetForStage === 'function' ?
        vm.runtime.getTargetForStage() :
        vm.runtime.targets.find(t => t && t.isStage);
    if (!stage) return false;

    const prevTargetId = vm.editingTarget ? vm.editingTarget.id : null;

    try {
        // Ensure a single sound copy exists on Stage
        const existingStageSoundItem = soundItems.find(item => item.targetId === stage.id);
        let stageSoundName = existingStageSoundItem ? existingStageSoundItem.name : null;

        if (!stageSoundName) {
            const srcTarget = vm.runtime.getTargetById(primarySound.targetId);
            const srcSounds = (srcTarget && srcTarget.sprite && srcTarget.sprite.sounds) || [];
            const srcSoundObj = srcSounds[primarySound.soundIndex] || primarySound.soundData;
            if (!srcSoundObj) return false;

            const clonedSound = Object.assign({}, srcSoundObj, {
                name: primarySound.name
            });
            if (typeof vm.addSound === 'function') {
                await vm.addSound(clonedSound, stage.id);
            } else if (typeof stage.addSound === 'function') {
                stage.addSound(clonedSound);
            }
            const stageSounds = (stage.sprite && stage.sprite.sounds) || [];
            const added = stageSounds[stageSounds.length - 1];
            stageSoundName = added ? added.name : primarySound.name;
        }

        // Check if any non-stage calls use sound_play vs sound_playuntildone
        let needNormalBroadcast = false;
        let needWaitBroadcast = false;
        const targetsToPatch = new Set(
            soundItems.filter(i => i.targetId !== stage.id).map(i => i.targetId)
        );
        const soundNamesByTarget = new Map();
        soundItems.forEach(i => {
            if (!soundNamesByTarget.has(i.targetId)) soundNamesByTarget.set(i.targetId, new Set());
            soundNamesByTarget.get(i.targetId).add(i.name);
        });

        for (const tid of targetsToPatch) {
            const t = vm.runtime.getTargetById(tid);
            if (!t || !t.blocks || !t.blocks._blocks) continue;
            const blocks = t.blocks._blocks;
            const names = soundNamesByTarget.get(tid);
            for (const bid of Object.keys(blocks)) {
                const b = blocks[bid];
                if (!b || (b.opcode !== 'sound_play' && b.opcode !== 'sound_playuntildone')) continue;
                const inp = b.inputs && b.inputs.SOUND_MENU;
                const menuBlock = inp && inp.block ? blocks[inp.block] : null;
                if (
                    menuBlock &&
                    menuBlock.opcode === 'sound_sounds_menu' &&
                    menuBlock.fields &&
                    menuBlock.fields.SOUND_MENU &&
                    names.has(menuBlock.fields.SOUND_MENU.value)
                ) {
                    if (b.opcode === 'sound_playuntildone') needWaitBroadcast = true;
                    else needNormalBroadcast = true;
                }
            }
        }

        const msgNormal = needNormalBroadcast ?
            ensureBroadcastOnStage(stage, `🔊 ${stageSoundName}`) :
            null;
        const msgWait = needWaitBroadcast ?
            ensureBroadcastOnStage(stage, `🔊 ${stageSoundName} (wait)`) :
            null;

        if (msgNormal) createStageSoundReceiver(stage, msgNormal, stageSoundName, false);
        if (msgWait) createStageSoundReceiver(stage, msgWait, stageSoundName, true);

        // Replace blocks in non-stage targets
        for (const tid of targetsToPatch) {
            const t = vm.runtime.getTargetById(tid);
            if (!t || !t.blocks || !t.blocks._blocks) continue;
            const blocks = t.blocks._blocks;
            const names = soundNamesByTarget.get(tid);
            for (const bid of Object.keys(blocks)) {
                const b = blocks[bid];
                if (!b || (b.opcode !== 'sound_play' && b.opcode !== 'sound_playuntildone')) continue;
                const inp = b.inputs && b.inputs.SOUND_MENU;
                const menuId = inp && inp.block;
                const menuBlock = menuId ? blocks[menuId] : null;
                if (
                    menuBlock &&
                    menuBlock.opcode === 'sound_sounds_menu' &&
                    menuBlock.fields &&
                    menuBlock.fields.SOUND_MENU &&
                    names.has(menuBlock.fields.SOUND_MENU.value)
                ) {
                    const isWait = b.opcode === 'sound_playuntildone';
                    const targetMsg = isWait ? msgWait : msgNormal;
                    if (menuId && typeof t.blocks.deleteBlock === 'function') {
                        t.blocks.deleteBlock(menuId);
                    }
                    const newMenuId = makeBlockId('uli_bmenu');
                    t.blocks.createBlock({
                        id: newMenuId,
                        opcode: 'event_broadcast_menu',
                        inputs: {},
                        fields: {
                            BROADCAST_OPTION: {
                                name: 'BROADCAST_OPTION',
                                id: targetMsg.id,
                                value: targetMsg.name,
                                variableType: 'broadcast_msg'
                            }
                        },
                        next: null,
                        topLevel: false,
                        parent: b.id,
                        shadow: true
                    });
                    b.opcode = isWait ? 'event_broadcastandwait' : 'event_broadcast';
                    b.inputs = {
                        BROADCAST_INPUT: {
                            name: 'BROADCAST_INPUT',
                            block: newMenuId,
                            shadow: newMenuId
                        }
                    };
                }
            }
        }

        // Delete duplicate sound entries in descending index order per target
        const indicesByTarget = new Map();
        for (const item of soundItems) {
            if (item.targetId === stage.id && item.name === stageSoundName) continue;
            if (!indicesByTarget.has(item.targetId)) indicesByTarget.set(item.targetId, []);
            indicesByTarget.get(item.targetId).push(item.soundIndex);
        }
        for (const [tid, indices] of indicesByTarget.entries()) {
            const t = vm.runtime.getTargetById(tid);
            if (!t) continue;
            const sortedDesc = Array.from(new Set(indices)).sort((a, b) => b - a);
            if (typeof vm.setEditingTarget === 'function' && typeof vm.deleteSound === 'function') {
                vm.setEditingTarget(tid);
                for (const sIdx of sortedDesc) {
                    vm.deleteSound(sIdx);
                }
            } else if (typeof t.deleteSound === 'function') {
                for (const sIdx of sortedDesc) {
                    t.deleteSound(sIdx);
                }
            }
        }

        return true;
    } finally {
        if (prevTargetId && vm.runtime.getTargetById(prevTargetId) && typeof vm.setEditingTarget === 'function') {
            vm.setEditingTarget(prevTargetId);
        }
        if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
        if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();
    }
};

const getExtensionBlockInfoMap = (runtime, extId) => {
    const map = new Map();
    if (!runtime || !Array.isArray(runtime._blockInfo)) return map;
    const cat = runtime._blockInfo.find(info => info && info.id === extId);
    if (!cat || !Array.isArray(cat.blocks)) return map;
    for (const entry of cat.blocks) {
        if (!entry || !entry.info) continue;
        const rawOp = entry.info.opcode;
        const fullOp = (entry.json && entry.json.type) || `${extId}_${rawOp}`;
        map.set(fullOp, entry.info);
    }
    return map;
};

const describeBlockInputValue = (blocksObj, inputObj, isRu) => {
    if (!inputObj || !inputObj.block) return '…';
    const child = blocksObj[inputObj.block];
    if (!child) return '…';

    const fields = child.fields || {};
    const fieldKeys = Object.keys(fields);
    if (child.shadow && fieldKeys.length > 0) {
        const val = fields[fieldKeys[0]] && fields[fieldKeys[0]].value;
        return `[${val !== undefined ? val : ''}]`;
    }
    if (fieldKeys.length > 0 && child.opcode && child.opcode.startsWith('data_')) {
        const val = fields[fieldKeys[0]] && fields[fieldKeys[0]].value;
        return `(${val || child.opcode})`;
    }
    return `(${child.opcode || (isRu ? 'блок' : 'block')})`;
};

const describeScriptContext = (blocksObj, block, runtime, isRu) => {
    let cur = block;
    let guard = 0;
    while (cur && cur.parent && guard < 200) {
        cur = blocksObj[cur.parent];
        guard++;
    }
    if (!cur) return isRu ? 'скрипт' : 'script';
    if (!isVmHatBlock(runtime, cur)) {
        return isRu ? 'отключённый стек (без шапки)' : 'disconnected stack (no hat)';
    }
    const op = String(cur.opcode || '');
    if (op === 'event_whenflagclicked') return isRu ? 'когда ⚑ нажат' : 'when green flag clicked';
    if (op === 'event_whenthisspriteclicked') return isRu ? 'когда спрайт нажат' : 'when this sprite clicked';
    if (op === 'control_start_as_clone') return isRu ? 'когда я начинаю как клон' : 'when I start as a clone';
    if (op === 'event_whenkeypressed') {
        const k = cur.fields && cur.fields.KEY_OPTION && cur.fields.KEY_OPTION.value;
        return isRu ? `когда клавиша [${k || '?'}] нажата` : `when [${k || '?'}] key pressed`;
    }
    if (op === 'event_whenbroadcastreceived') {
        const m = cur.fields && cur.fields.BROADCAST_OPTION && cur.fields.BROADCAST_OPTION.value;
        return isRu ? `когда я получу [${m || '?'}]` : `when I receive [${m || '?'}]`;
    }
    if (op === 'procedures_definition') {
        const protoId = cur.inputs && cur.inputs.custom_block && cur.inputs.custom_block.block;
        const proto = protoId ? blocksObj[protoId] : null;
        const proccode = proto && proto.mutation && proto.mutation.proccode;
        return isRu ? `определение «${proccode || 'Мой блок'}»` : `define "${proccode || 'My Block'}"`;
    }
    return op;
};

const inferBlockRole = (blocksObj, block, blockInfo, runtime) => {
    if (isVmHatBlock(runtime, block)) return 'hat';
    if (blockInfo && blockInfo.blockType) {
        const bt = String(blockInfo.blockType).toLowerCase();
        if (bt === 'hat' || bt === 'event') return 'hat';
        if (bt === 'reporter') return 'reporter';
        if (bt === 'boolean') return 'boolean';
        if (bt === 'conditional' || bt === 'loop') return 'c-block';
        if (bt === 'command') return 'command';
    }
    if (block.parent && blocksObj[block.parent]) {
        const p = blocksObj[block.parent];
        if (p.inputs) {
            for (const key of Object.keys(p.inputs)) {
                if (key === 'SUBSTACK' || key === 'SUBSTACK2') continue;
                if (p.inputs[key] && p.inputs[key].block === block.id) {
                    return 'reporter';
                }
            }
        }
    }
    return 'command';
};

const formatExtensionBlockSummary = (blocksObj, block, blockInfo, extId, isRu) => {
    const op = String(block.opcode || '');
    const inputs = block.inputs || {};
    const fields = block.fields || {};

    if (blockInfo && typeof blockInfo.text === 'string' && blockInfo.text.trim()) {
        let text = blockInfo.text;
        text = text.replace(/\[([^\]]+)\]/g, (_, argName) => {
            if (inputs[argName]) return describeBlockInputValue(blocksObj, inputs[argName], isRu);
            if (fields[argName]) return `[${fields[argName].value}]`;
            return `[${argName}]`;
        });
        return text;
    }

    const shortOp = op.startsWith(`${extId}_`) ? op.slice(extId.length + 1) : op;
    const args = [];
    for (const fk of Object.keys(fields)) {
        if (fields[fk] && fields[fk].value !== undefined) {
            args.push(`${fk}=${fields[fk].value}`);
        }
    }
    for (const ik of Object.keys(inputs)) {
        args.push(`${ik}:${describeBlockInputValue(blocksObj, inputs[ik], isRu)}`);
    }
    return args.length > 0 ? `${shortOp} (${args.join(', ')})` : shortOp;
};

const getExtensionWorkaroundTips = (extId, usages, isRu) => {
    const tips = [];
    const roles = new Set(usages.map(u => u.role));

    const known = {
        pen: isRu ?
            'Перо: замените «штамп» на «создать клон самого себя» (с лимитом клонов), а рисование линий/фигур — на заранее нарисованные векторные костюмы или масштабируемые полоски-спрайты.' :
            'Pen: replace "stamp" with sprite clones ("create clone of myself"), and line/shape drawing with stretched/rotated costume sprites.',
        music: isRu ?
            'Музыка: замените нотные блоки на короткие заранее записанные сэмплы WAV/MP3 + блок «установить эффект [высота тона]» (10 единиц ≈ 1 полутон).' :
            'Music: replace note blocks with short pre-recorded instrument samples + "set [pitch] effect" (10 units ≈ 1 semitone).',
        text2speech: isRu ?
            'Текст в речь: озвучьте нужные фразы заранее, импортируйте в звуки проекта и запускайте через «включить звук» / «играть звук до конца».' :
            'Text to Speech: pre-record or generate the spoken phrases as audio files and play them with standard Sound blocks.',
        translate: isRu ?
            'Перевод: храните заранее переведённые фразы в списке проекта и выбирайте нужную строку по индексу языка.' :
            'Translate: store pre-translated phrases in a project list and look them up by language index.',
        makeymakey: isRu ?
            'Makey Makey: замените «когда клавиши нажаты по порядку» на обычное событие «когда клавиша нажата» и проверку списка последних нажатий.' :
            'Makey Makey: replace sequence hat blocks with standard "when key pressed" + a list tracking recent key presses.',
        videoSensing: isRu ?
            'Видеораспознавание: прямого встроенного аналога камеры нет — замените управление движением на мышь/клавиатуру или экранные кнопки.' :
            'Video Sensing: no built-in camera alternative exists; replace motion input with mouse, keyboard, or on-screen controls.'
    };

    if (known[extId]) {
        tips.push(known[extId]);
    } else {
        tips.push(isRu ?
            `Пользовательское/специальное расширение «${extId}»: вынесите повторяющуюся логику в «Мои блоки» (процедуры), а хранение состояния и данных — в списки и переменные.` :
            `Extension "${extId}": move reusable logic into "My Blocks" (custom procedures) and store state/lookup data in variables and lists.`);
    }

    if (roles.has('hat')) {
        tips.push(isRu ?
            'Блоки-шапки расширения: замените на «когда ⚑ нажат» + цикл «повторять всегда → если <> то» или на «когда я получу [сообщение]».' :
            'Extension hat blocks: replace with "when green flag clicked" + "forever -> if <>" polling or "when I receive [message]".');
    }
    if (roles.has('reporter') || roles.has('boolean')) {
        tips.push(isRu ?
            'Блоки-значения/условия: вычисляйте значение заранее через обычные операторы/переменные или подставьте временную константу перед удалением.' :
            'Reporter/boolean blocks: compute the value using standard operators/variables or substitute a placeholder value before removal.');
    }

    return tips;
};

const inspectExtensionUsage = (vm, extId, isRu = false) => {
    const empty = {
        extId,
        totalCount: 0,
        targetCount: 0,
        usages: [],
        opcodeCounts: [],
        tips: getExtensionWorkaroundTips(extId, [], isRu)
    };
    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets) || !extId) return empty;

    const runtime = vm.runtime;
    const blockInfoMap = getExtensionBlockInfoMap(runtime, extId);
    const targets = runtime.targets.filter(t => t && t.isOriginal);
    const usages = [];
    const opcodeCountMap = new Map();
    const targetIds = new Set();

    for (let idx = 0; idx < targets.length; idx++) {
        const target = targets[idx];
        const targetName = getTargetDisplayName(target, idx);
        const blocksObj = (target.blocks && target.blocks._blocks) ? target.blocks._blocks : {};

        for (const bid of Object.keys(blocksObj)) {
            const b = blocksObj[bid];
            if (!b) continue;
            if (getExtensionIdForOpcode(b.opcode) !== extId) continue;
            // Skip shadow menu blocks attached to a parent block of the same extension
            if (b.shadow && b.parent && blocksObj[b.parent] &&
                getExtensionIdForOpcode(blocksObj[b.parent].opcode) === extId) {
                continue;
            }

            const info = blockInfoMap.get(b.opcode) || null;
            const role = inferBlockRole(blocksObj, b, info, runtime);
            const summary = formatExtensionBlockSummary(blocksObj, b, info, extId, isRu);
            const scriptContext = describeScriptContext(blocksObj, b, runtime, isRu);

            targetIds.add(target.id);
            opcodeCountMap.set(b.opcode, (opcodeCountMap.get(b.opcode) || 0) + 1);
            usages.push({
                id: `${target.id}:${b.id}`,
                targetId: target.id,
                targetName,
                isStage: Boolean(target.isStage),
                blockId: b.id,
                opcode: b.opcode,
                role,
                summary,
                scriptContext
            });
        }
    }

    const opcodeCounts = Array.from(opcodeCountMap.entries())
        .map(([opcode, count]) => ({opcode, count}))
        .sort((a, b) => b.count - a.count);

    return {
        extId,
        totalCount: usages.length,
        targetCount: targetIds.size,
        usages,
        opcodeCounts,
        tips: getExtensionWorkaroundTips(extId, usages, isRu)
    };
};

const spliceOutExtensionBlock = (target, blockId, preserveRestOfScripts) => {
    const blocksObj = target && target.blocks && target.blocks._blocks;
    if (!blocksObj || !blocksObj[blockId]) return;
    const block = blocksObj[blockId];

    if (!preserveRestOfScripts) {
        if (block.parent && blocksObj[block.parent]) {
            const p = blocksObj[block.parent];
            if (p.next === block.id) {
                p.next = null;
            } else if (p.inputs) {
                for (const key of Object.keys(p.inputs)) {
                    const inp = p.inputs[key];
                    if (inp && inp.block === block.id) {
                        inp.block = inp.shadow || null;
                    }
                }
            }
            block.parent = null;
        }
        if (typeof target.blocks.deleteBlock === 'function') {
            target.blocks.deleteBlock(block.id);
        } else {
            delete blocksObj[block.id];
        }
        return;
    }

    const parentId = block.parent;
    const nextId = block.next;
    const parentBlock = parentId ? blocksObj[parentId] : null;
    const nextBlock = nextId ? blocksObj[nextId] : null;

    // Case 1: reporter/boolean plugged into an input slot (not SUBSTACK/SUBSTACK2)
    let isInputValueBlock = false;
    if (parentBlock && parentBlock.inputs) {
        for (const key of Object.keys(parentBlock.inputs)) {
            if (key === 'SUBSTACK' || key === 'SUBSTACK2') continue;
            const inp = parentBlock.inputs[key];
            if (inp && inp.block === block.id) {
                inp.block = inp.shadow || null;
                isInputValueBlock = true;
            }
        }
    }

    if (!isInputValueBlock) {
        // Case 2: stack/hat block — rewire parent -> next so the rest of the script survives
        if (parentBlock) {
            if (parentBlock.next === block.id) {
                parentBlock.next = nextId || null;
            } else if (parentBlock.inputs) {
                for (const key of Object.keys(parentBlock.inputs)) {
                    const inp = parentBlock.inputs[key];
                    if (inp && inp.block === block.id) {
                        inp.block = nextId || null;
                    }
                }
            }
        }
        if (nextBlock) {
            nextBlock.parent = parentBlock ? parentBlock.id : null;
            if (!parentBlock) {
                nextBlock.topLevel = true;
                if (typeof block.x === 'number' && typeof nextBlock.x !== 'number') nextBlock.x = block.x;
                if (typeof block.y === 'number' && typeof nextBlock.y !== 'number') nextBlock.y = block.y;
                if (Array.isArray(target.blocks._scripts) && !target.blocks._scripts.includes(nextBlock.id)) {
                    target.blocks._scripts.push(nextBlock.id);
                }
            }
        }
    }

    block.parent = null;
    block.next = null;
    if (typeof target.blocks.deleteBlock === 'function') {
        target.blocks.deleteBlock(block.id);
    } else {
        delete blocksObj[block.id];
    }
};

const removeExtensionFromProject = (vm, extId, options = {}) => {
    if (!vm || !vm.runtime || !extId) return {removedBlocks: 0, removedExtension: false};
    const preserveRestOfScripts = options.preserveRestOfScripts !== false;
    const runtime = vm.runtime;
    const targets = Array.isArray(runtime.targets) ? runtime.targets : [];
    let removedBlocks = 0;

    for (const target of targets) {
        if (!target || !target.blocks || !target.blocks._blocks) continue;
        const blocksObj = target.blocks._blocks;
        // Loop until no blocks of extId remain on this target
        let guard = 0;
        while (guard < 5000) {
            guard++;
            const nextExtBlockId = Object.keys(blocksObj).find(bid => {
                const b = blocksObj[bid];
                if (!b) return false;
                if (getExtensionIdForOpcode(b.opcode) !== extId) return false;
                if (b.shadow && b.parent && blocksObj[b.parent] &&
                    getExtensionIdForOpcode(blocksObj[b.parent].opcode) === extId) {
                    return false;
                }
                return true;
            });
            if (!nextExtBlockId) break;
            spliceOutExtensionBlock(target, nextExtBlockId, preserveRestOfScripts);
            removedBlocks++;
        }
    }

    // Remove extension monitors if any
    if (runtime._monitorState && typeof runtime._monitorState.keySeq === 'function') {
        const monitorIds = Array.from(runtime._monitorState.keys ? runtime._monitorState.keys() : []);
        for (const mid of monitorIds) {
            const monBlock = runtime.monitorBlocks && runtime.monitorBlocks.getBlock ?
                runtime.monitorBlocks.getBlock(mid) :
                null;
            const monOp = monBlock ? monBlock.opcode : String(mid);
            if (getExtensionIdForOpcode(monOp) === extId) {
                if (typeof runtime.requestRemoveMonitor === 'function') {
                    runtime.requestRemoveMonitor(mid);
                }
                if (runtime.monitorBlocks && typeof runtime.monitorBlocks.deleteBlock === 'function') {
                    runtime.monitorBlocks.deleteBlock(mid);
                }
            }
        }
    }

    // Remove from extensionManager & runtime
    const em = vm.extensionManager;
    let removedExtension = false;
    if (em) {
        if (em._loadedExtensions && typeof em._loadedExtensions.delete === 'function') {
            if (em._loadedExtensions.delete(extId)) removedExtension = true;
        }
        if (em.extensionURLs && Object.prototype.hasOwnProperty.call(em.extensionURLs, extId)) {
            delete em.extensionURLs[extId];
            removedExtension = true;
        }
    }
    if (Array.isArray(runtime._blockInfo)) {
        const before = runtime._blockInfo.length;
        runtime._blockInfo = runtime._blockInfo.filter(info => info && info.id !== extId);
        if (runtime._blockInfo.length !== before) removedExtension = true;
    }
    if (runtime.extensionStorage && Object.prototype.hasOwnProperty.call(runtime.extensionStorage, extId)) {
        delete runtime.extensionStorage[extId];
        removedExtension = true;
    }
    if (runtime._primitives) {
        for (const op of Object.keys(runtime._primitives)) {
            if (getExtensionIdForOpcode(op) === extId) {
                delete runtime._primitives[op];
            }
        }
    }
    if (runtime._hats) {
        for (const op of Object.keys(runtime._hats)) {
            if (getExtensionIdForOpcode(op) === extId) {
                delete runtime._hats[op];
            }
        }
    }

    if (typeof runtime.emit === 'function') {
        runtime.emit('BLOCKSINFO_UPDATE', {
            id: extId,
            customFieldTypes: {},
            menus: [],
            blocks: []
        });
    }
    if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
    if (typeof vm.emitWorkspaceUpdate === 'function') vm.emitWorkspaceUpdate();
    if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();

    return {
        removedBlocks,
        removedExtension: removedExtension || removedBlocks > 0
    };
};

const LAME_SUPPORTED_RATES = [48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];

const pickSupportedMp3SampleRate = rate => {
    const r = Number(rate) || 44100;
    if (LAME_SUPPORTED_RATES.includes(r)) return r;
    let best = 44100;
    let bestDiff = Infinity;
    for (const candidate of LAME_SUPPORTED_RATES) {
        const diff = Math.abs(candidate - r);
        if (diff < bestDiff) {
            bestDiff = diff;
            best = candidate;
        }
    }
    return best;
};

const resampleFloat32 = (samples, srcRate, dstRate) => {
    if (!samples || srcRate === dstRate || srcRate <= 0 || dstRate <= 0) return samples;
    const ratio = srcRate / dstRate;
    const newLen = Math.max(1, Math.round(samples.length / ratio));
    const out = new Float32Array(newLen);
    for (let i = 0; i < newLen; i++) {
        const srcPos = i * ratio;
        const idx0 = Math.floor(srcPos);
        const idx1 = Math.min(samples.length - 1, idx0 + 1);
        const frac = srcPos - idx0;
        out[i] = (samples[idx0] * (1 - frac)) + (samples[idx1] * frac);
    }
    return out;
};

const float32ToInt16 = samples => {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
        const clamped = Math.max(-1, Math.min(1, samples[i]));
        out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    }
    return out;
};

const parseWavPcm = bytes => {
    if (!bytes || bytes.length < 44) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const str4 = off => String.fromCharCode(
        bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]
    );
    if (str4(0) !== 'RIFF' || str4(8) !== 'WAVE') return null;

    let offset = 12;
    let audioFormat = 1;
    let numChannels = 1;
    let sampleRate = 44100;
    let bitsPerSample = 16;
    let dataOffset = -1;
    let dataSize = 0;

    while (offset + 8 <= bytes.length) {
        const chunkId = str4(offset);
        const chunkSize = view.getUint32(offset + 4, true);
        const chunkDataStart = offset + 8;
        if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataStart + 16 <= bytes.length) {
            audioFormat = view.getUint16(chunkDataStart, true);
            numChannels = view.getUint16(chunkDataStart + 2, true);
            sampleRate = view.getUint32(chunkDataStart + 4, true);
            bitsPerSample = view.getUint16(chunkDataStart + 14, true);
        } else if (chunkId === 'data') {
            dataOffset = chunkDataStart;
            dataSize = Math.min(chunkSize, bytes.length - chunkDataStart);
            break;
        }
        offset = chunkDataStart + chunkSize + (chunkSize % 2);
    }

    if (dataOffset < 0 || dataSize <= 0 || (audioFormat !== 1 && audioFormat !== 3)) {
        return null;
    }

    const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
    const frameSize = bytesPerSample * numChannels;
    const frameCount = Math.floor(dataSize / frameSize);
    const outChannels = Math.min(2, Math.max(1, numChannels));
    const channels = Array.from({length: outChannels}, () => new Float32Array(frameCount));

    for (let i = 0; i < frameCount; i++) {
        const framePos = dataOffset + (i * frameSize);
        for (let ch = 0; ch < outChannels; ch++) {
            const p = framePos + (ch * bytesPerSample);
            let sample = 0;
            if (audioFormat === 3 && bitsPerSample === 32) {
                sample = view.getFloat32(p, true);
            } else if (bitsPerSample === 8) {
                sample = (bytes[p] - 128) / 128;
            } else if (bitsPerSample === 16) {
                sample = view.getInt16(p, true) / 32768;
            } else if (bitsPerSample === 24) {
                const b0 = bytes[p];
                const b1 = bytes[p + 1];
                const b2 = bytes[p + 2];
                let val = b0 | (b1 << 8) | (b2 << 16);
                if (val & 0x800000) val |= ~0xffffff;
                sample = val / 8388608;
            } else if (bitsPerSample === 32) {
                sample = view.getInt32(p, true) / 2147483648;
            }
            channels[ch][i] = sample;
        }
    }

    return {
        channels,
        sampleRate,
        sampleCount: frameCount,
        audioBuffer: null
    };
};

const decodeSoundToChannels = async soundBytes => {
    const AudioCtx = typeof window !== 'undefined' ?
        (window.AudioContext || window.webkitAudioContext) :
        null;

    if (AudioCtx) {
        const ctx = new AudioCtx();
        try {
            const copy = soundBytes.buffer.slice(
                soundBytes.byteOffset,
                soundBytes.byteOffset + soundBytes.byteLength
            );
            const audioBuffer = await ctx.decodeAudioData(copy);
            const chCount = Math.min(2, Math.max(1, audioBuffer.numberOfChannels || 1));
            const channels = [];
            for (let ch = 0; ch < chCount; ch++) {
                channels.push(new Float32Array(audioBuffer.getChannelData(ch)));
            }
            return {
                channels,
                sampleRate: audioBuffer.sampleRate,
                sampleCount: audioBuffer.length,
                audioBuffer
            };
        } catch (err) {
            const wavFallback = parseWavPcm(soundBytes);
            if (wavFallback) return wavFallback;
            throw err;
        } finally {
            if (typeof ctx.close === 'function') {
                ctx.close().catch(() => {});
            }
        }
    }

    const wavParsed = parseWavPcm(soundBytes);
    if (wavParsed) return wavParsed;
    throw new Error('Audio decoding is unavailable in this environment');
};

const encodeChannelsToMp3 = ({channels, sampleRate}, kbps = 128) => {
    const chCount = Math.min(2, Math.max(1, channels.length));
    const targetRate = pickSupportedMp3SampleRate(sampleRate);
    const leftFloat = resampleFloat32(channels[0], sampleRate, targetRate);
    const rightFloat = chCount > 1 ? resampleFloat32(channels[1], sampleRate, targetRate) : null;

    const leftInt16 = float32ToInt16(leftFloat);
    const rightInt16 = rightFloat ? float32ToInt16(rightFloat) : null;

    const encoder = new Mp3Encoder(chCount, targetRate, kbps);
    const chunks = [];
    const blockSize = 1152;

    for (let i = 0; i < leftInt16.length; i += blockSize) {
        const leftChunk = leftInt16.subarray(i, i + blockSize);
        const mp3buf = rightInt16 ?
            encoder.encodeBuffer(leftChunk, rightInt16.subarray(i, i + blockSize)) :
            encoder.encodeBuffer(leftChunk);
        if (mp3buf && mp3buf.length > 0) {
            chunks.push(new Uint8Array(mp3buf));
        }
    }
    const flushBuf = encoder.flush();
    if (flushBuf && flushBuf.length > 0) {
        chunks.push(new Uint8Array(flushBuf));
    }

    let totalLen = 0;
    for (const c of chunks) totalLen += c.length;
    const mp3Bytes = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
        mp3Bytes.set(c, offset);
        offset += c.length;
    }

    return {
        mp3Bytes,
        sampleRate: targetRate,
        sampleCount: leftInt16.length
    };
};

const convertSoundToMp3 = async (vm, targetId, soundIndex, options = {}) => {
    if (!vm || !vm.runtime) {
        throw new Error('Runtime is unavailable');
    }
    const target = vm.runtime.getTargetById(targetId);
    const sounds = (target && target.sprite && target.sprite.sounds) || [];
    const sound = sounds[soundIndex];
    if (!sound) {
        throw new Error('Sound not found');
    }

    const rawBytes = toUint8Array(sound.asset && sound.asset.data);
    if (!rawBytes || rawBytes.length === 0) {
        throw new Error('Sound audio data is empty');
    }

    const originalMd5ext = sound.md5 || `${sound.assetId}.${sound.dataFormat || 'wav'}`;
    const decoded = await decodeSoundToChannels(rawBytes);
    const kbps = options.kbps || 128;
    const encoded = encodeChannelsToMp3(decoded, kbps);

    const storage = vm.runtime.storage;
    const newAsset = storage && typeof storage.createAsset === 'function' ?
        storage.createAsset(
            storage.AssetType.Sound,
            (storage.DataFormat && storage.DataFormat.MP3) || 'mp3',
            encoded.mp3Bytes,
            null,
            true
        ) :
        {
            assetId: `mp3_${Date.now().toString(36)}`,
            dataFormat: 'mp3',
            data: encoded.mp3Bytes
        };

    const newAssetId = newAsset.assetId;
    const newMd5 = `${newAssetId}.mp3`;

    // Update this sound (and any other target sounds sharing the exact same original md5ext)
    const targets = Array.isArray(vm.runtime.targets) ? vm.runtime.targets : [target];
    let updatedCount = 0;
    for (const t of targets) {
        const list = (t && t.sprite && t.sprite.sounds) || [];
        for (const s of list) {
            if (!s) continue;
            const sMd5ext = s.md5 || `${s.assetId}.${s.dataFormat || 'wav'}`;
            if (s === sound || sMd5ext === originalMd5ext) {
                if (s.broken) delete s.broken;
                s.format = '';
                s.dataFormat = 'mp3';
                s.asset = newAsset;
                s.assetId = newAssetId;
                s.md5 = newMd5;
                s.rate = encoded.sampleRate;
                s.sampleCount = encoded.sampleCount;
                if (
                    s.soundId &&
                    decoded.audioBuffer &&
                    t.sprite &&
                    t.sprite.soundBank &&
                    typeof t.sprite.soundBank.getSoundPlayer === 'function'
                ) {
                    const player = t.sprite.soundBank.getSoundPlayer(s.soundId);
                    if (player) player.buffer = decoded.audioBuffer;
                }
                updatedCount++;
            }
        }
    }

    if (!options.skipEmit) {
        if (typeof vm.runtime.emitProjectChanged === 'function') vm.runtime.emitProjectChanged();
        if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
        if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();
    }

    return {
        converted: updatedCount > 0,
        updatedCount,
        beforeBytes: rawBytes.length,
        afterBytes: encoded.mp3Bytes.length,
        savedBytes: Math.max(0, rawBytes.length - encoded.mp3Bytes.length),
        newMd5
    };
};

const convertAllWavSoundsToMp3 = async (vm, items = null, options = {}) => {
    if (!vm || !vm.runtime || !Array.isArray(vm.runtime.targets)) {
        throw new Error('Runtime is unavailable');
    }

    const candidates = [];
    const seenMd5 = new Set();

    if (Array.isArray(items) && items.length > 0) {
        for (const item of items) {
            if (!item || !item.targetId) continue;
            const t = vm.runtime.getTargetById(item.targetId);
            const list = (t && t.sprite && Array.isArray(t.sprite.sounds)) ? t.sprite.sounds : [];
            let sIdx = Number.isInteger(item.soundIndex) ? item.soundIndex : -1;
            let sObj = sIdx >= 0 && sIdx < list.length ? list[sIdx] : null;
            if (item.md5ext && (!sObj || (sObj.md5 || `${sObj.assetId}.${sObj.dataFormat || 'wav'}`) !== item.md5ext)) {
                sIdx = list.findIndex(s => s && (s.md5 || `${s.assetId}.${s.dataFormat || 'wav'}`) === item.md5ext);
                sObj = sIdx >= 0 ? list[sIdx] : null;
            }
            if (!sObj) continue;
            const fmt = String(sObj.dataFormat || 'wav').toLowerCase();
            if (fmt !== 'wav') continue;
            const md5ext = sObj.md5 || `${sObj.assetId}.${fmt}`;
            if (seenMd5.has(md5ext)) continue;
            seenMd5.add(md5ext);
            candidates.push({targetId: item.targetId, soundIndex: sIdx, md5ext, name: sObj.name || item.soundName || ''});
        }
    } else {
        const targets = vm.runtime.targets.filter(t => t && t.isOriginal);
        for (const t of targets) {
            const list = (t.sprite && Array.isArray(t.sprite.sounds)) ? t.sprite.sounds : [];
            for (let sIdx = 0; sIdx < list.length; sIdx++) {
                const sObj = list[sIdx];
                if (!sObj) continue;
                const fmt = String(sObj.dataFormat || 'wav').toLowerCase();
                if (fmt !== 'wav') continue;
                const md5ext = sObj.md5 || `${sObj.assetId}.${fmt}`;
                if (seenMd5.has(md5ext)) continue;
                seenMd5.add(md5ext);
                candidates.push({targetId: t.id, soundIndex: sIdx, md5ext, name: sObj.name || ''});
            }
        }
    }

    let convertedCount = 0;
    let updatedEntries = 0;
    let failedCount = 0;
    let beforeBytes = 0;
    let afterBytes = 0;
    let firstError = null;
    const total = candidates.length;

    try {
        for (let i = 0; i < candidates.length; i++) {
            const c = candidates[i];
            if (typeof options.onProgress === 'function') {
                options.onProgress({done: i, total, currentName: c.name});
            }
            try {
                // Re-resolve index in case sound list changed
                const t = vm.runtime.getTargetById(c.targetId);
                const list = (t && t.sprite && Array.isArray(t.sprite.sounds)) ? t.sprite.sounds : [];
                let sIdx = c.soundIndex;
                const current = sIdx >= 0 && sIdx < list.length ? list[sIdx] : null;
                if (!current || (current.md5 || `${current.assetId}.${current.dataFormat || 'wav'}`) !== c.md5ext) {
                    sIdx = list.findIndex(s => s && (s.md5 || `${s.assetId}.${s.dataFormat || 'wav'}`) === c.md5ext);
                }
                if (sIdx < 0) continue;
                const targetSound = list[sIdx];
                if (String(targetSound.dataFormat || 'wav').toLowerCase() !== 'wav') continue;

                const res = await convertSoundToMp3(vm, c.targetId, sIdx, {
                    kbps: options.kbps || 128,
                    skipEmit: true
                });
                if (res && res.converted) {
                    convertedCount++;
                    updatedEntries += res.updatedCount || 1;
                    beforeBytes += res.beforeBytes || 0;
                    afterBytes += res.afterBytes || 0;
                }
            } catch (err) {
                failedCount++;
                if (!firstError) firstError = err;
            }
            if (i + 1 < candidates.length) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }
    } finally {
        if (convertedCount > 0) {
            if (typeof vm.runtime.emitProjectChanged === 'function') vm.runtime.emitProjectChanged();
            if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
            if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();
        }
    }

    if (convertedCount === 0 && firstError) {
        throw firstError;
    }

    return {
        convertedCount,
        updatedEntries,
        failedCount,
        beforeBytes,
        afterBytes,
        savedBytes: Math.max(0, beforeBytes - afterBytes)
    };
};

const deleteAllUnusedSounds = (vm, items = []) => {
    if (!vm || !vm.runtime || !Array.isArray(items) || items.length === 0) {
        return {deletedCount: 0, targetCount: 0};
    }

    const byTarget = new Map();
    for (const item of items) {
        if (!item || !item.targetId || !Number.isInteger(item.soundIndex)) continue;
        if (!byTarget.has(item.targetId)) byTarget.set(item.targetId, new Map());
        const idxMap = byTarget.get(item.targetId);
        if (!idxMap.has(item.soundIndex)) {
            idxMap.set(item.soundIndex, item);
        }
    }

    const prevId = vm.editingTarget ? vm.editingTarget.id : null;
    let deletedCount = 0;
    let targetCount = 0;

    try {
        for (const [targetId, idxMap] of byTarget.entries()) {
            const target = vm.runtime.getTargetById(targetId);
            const sounds = (target && target.sprite && Array.isArray(target.sprite.sounds)) ?
                target.sprite.sounds :
                null;
            if (!target || !sounds) continue;

            const sortedDesc = Array.from(idxMap.keys()).sort((a, b) => b - a);
            let targetDeleted = 0;
            if (typeof vm.setEditingTarget === 'function' && typeof vm.deleteSound === 'function') {
                vm.setEditingTarget(targetId);
                for (const sIdx of sortedDesc) {
                    if (sIdx < 0 || sIdx >= target.sprite.sounds.length) continue;
                    vm.deleteSound(sIdx);
                    deletedCount++;
                    targetDeleted++;
                }
            } else if (typeof target.deleteSound === 'function') {
                for (const sIdx of sortedDesc) {
                    if (sIdx < 0 || sIdx >= target.sprite.sounds.length) continue;
                    target.deleteSound(sIdx);
                    deletedCount++;
                    targetDeleted++;
                }
            }
            if (targetDeleted > 0) targetCount++;
        }
    } finally {
        if (prevId && vm.runtime.getTargetById(prevId) && typeof vm.setEditingTarget === 'function') {
            vm.setEditingTarget(prevId);
        }
        if (deletedCount > 0) {
            if (typeof vm.runtime.emitProjectChanged === 'function') vm.runtime.emitProjectChanged();
            if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
            if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();
        }
    }

    return {deletedCount, targetCount};
};

const applyRecommendationAction = async ({
    vm,
    recommendation,
    onActivateTab,
    onOpenCleanup,
    onCloseModal
}) => {
    if (!vm || !recommendation) return {applied: false, navigated: false};
    const {actionType, payload} = recommendation;

    if (actionType === 'dedupe-sound-broadcast') {
        const applied = await applySoundBroadcastDedupe(vm, recommendation);
        return {applied, navigated: false};
    }

    if (actionType === 'delete-sound') {
        const prevId = vm.editingTarget ? vm.editingTarget.id : null;
        try {
            if (typeof vm.setEditingTarget === 'function' && typeof vm.deleteSound === 'function') {
                vm.setEditingTarget(payload.targetId);
                vm.deleteSound(payload.soundIndex);
            }
        } finally {
            if (prevId && vm.runtime.getTargetById(prevId) && typeof vm.setEditingTarget === 'function') {
                vm.setEditingTarget(prevId);
            }
            if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
            if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();
        }
        return {applied: true, navigated: false};
    }

    if (actionType === 'delete-all-unused-sounds') {
        const res = deleteAllUnusedSounds(vm, payload && payload.items);
        return {applied: res.deletedCount > 0, navigated: false, result: res};
    }

    if (actionType === 'clear-initial-value' || actionType === 'delete-unused-variable') {
        const target = vm.runtime.getTargetById(payload.targetId);
        const variable = target && target.variables ? target.variables[payload.varId] : null;
        if (variable) {
            if (actionType === 'delete-unused-variable') {
                if (typeof target.deleteVariable === 'function') {
                    target.deleteVariable(payload.varId);
                } else {
                    delete target.variables[payload.varId];
                }
            } else {
                variable.value = variable.type === 'list' ? [] : '';
            }
            if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
            if (typeof vm.refreshWorkspace === 'function') vm.refreshWorkspace();
            return {applied: true, navigated: false};
        }
        return {applied: false, navigated: false};
    }

    if (actionType === 'remove-unused-extension') {
        const res = removeExtensionFromProject(vm, payload.extId, {preserveRestOfScripts: true});
        return {applied: Boolean(res.removedExtension), navigated: false};
    }

    if (actionType === 'convert-sound-to-mp3') {
        const res = await convertSoundToMp3(vm, payload.targetId, payload.soundIndex);
        return {applied: Boolean(res.converted), navigated: false, result: res};
    }

    if (actionType === 'convert-all-sounds-to-mp3') {
        const res = await convertAllWavSoundsToMp3(vm, payload && payload.items);
        return {applied: res.convertedCount > 0, navigated: false, result: res};
    }

    if (actionType === 'goto-costume') {
        const target = vm.runtime.getTargetById(payload.targetId);
        if (target && typeof vm.setEditingTarget === 'function') {
            vm.setEditingTarget(payload.targetId);
            if (typeof target.setCostume === 'function' && Number.isInteger(payload.costumeIndex)) {
                target.setCostume(payload.costumeIndex);
            }
        }
        if (typeof onActivateTab === 'function') onActivateTab(1);
        if (typeof onCloseModal === 'function') onCloseModal();
        return {applied: false, navigated: true};
    }

    if (actionType === 'goto-sound') {
        if (typeof vm.setEditingTarget === 'function') {
            vm.setEditingTarget(payload.targetId);
        }
        if (typeof onActivateTab === 'function') onActivateTab(2);
        if (typeof onCloseModal === 'function') onCloseModal();
        return {applied: false, navigated: true};
    }

    if (actionType === 'open-cleanup') {
        if (typeof onCloseModal === 'function') onCloseModal();
        if (typeof onOpenCleanup === 'function') onOpenCleanup();
        return {applied: false, navigated: true};
    }

    return {applied: false, navigated: false};
};

export {
    CATEGORIES,
    formatBytes,
    formatDuration,
    getExtensionIdForOpcode,
    inspectExtensionUsage,
    removeExtensionFromProject,
    convertSoundToMp3,
    convertAllWavSoundsToMp3,
    deleteAllUnusedSounds,
    analyzeProjectResources,
    buildOptimizationRecommendations,
    applyRecommendationAction
};
