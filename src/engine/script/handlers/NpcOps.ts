import CategoryType from '#/cache/config/CategoryType.js';
import InvType from '#/cache/config/InvType.js';
import NpcType from '#/cache/config/NpcType.js';
import ObjType from '#/cache/config/ObjType.js';
import VarNpcType from '#/cache/config/VarNpcType.js';
import { ParamHelper } from '#/cache/config/ParamHelper.js';
import ParamType from '#/cache/config/ParamType.js';
import SpotanimType from '#/cache/config/SpotanimType.js';
import { CoordGrid } from '#/engine/CoordGrid.js';
import Entity from '#/engine/entity/Entity.js';
import { EntityLifeCycle } from '#/engine/entity/EntityLifeCycle.js';
import { HuntVis } from '#/engine/entity/hunt/HuntVis.js';
import { Interaction } from '#/engine/entity/Interaction.js';
import Loc from '#/engine/entity/Loc.js';
import Npc from '#/engine/entity/Npc.js';
import type { NamedPet } from '#/engine/Inventory.js';
import { NpcIteratorType } from '#/engine/entity/NpcIteratorType.js';
import { NpcMode } from '#/engine/entity/NpcMode.js';
import { NpcStat } from '#/engine/entity/NpcStat.js';
import Obj from '#/engine/entity/Obj.js';
import { NpcHuntAllCommandIterator, NpcIterator } from '#/engine/script/ScriptIterators.js';
import { ScriptOpcode } from '#/engine/script/ScriptOpcode.js';
import { ActiveNpc, ActivePlayer, ProtectedActivePlayer } from '#/engine/script/ScriptPointer.js';
import { CommandHandlers } from '#/engine/script/ScriptRunner.js';
import ScriptState from '#/engine/script/ScriptState.js';
import {
    CategoryTypeValid,
    check,
    CoordValid,
    DurationValid,
    HitTypeValid,
    HuntTypeValid,
    HuntVisValid,
    NpcModeValid,
    NpcStatValid,
    NpcTypeValid,
    NumberNotNull,
    ParamTypeValid,
    QueueValid,
    SpotAnimTypeValid
} from '#/engine/script/ScriptValidators.js';
import ServerTriggerType from '#/engine/script/ServerTriggerType.js';
import World from '#/engine/World.js';

const MAX_PET_COINS = 0x7fffffff;

function petQualifier(npc: Npc): string {
    const petItem = ParamHelper.getIntParam(ParamType.getId('pet_item_id'), NpcType.get(npc.type), -1);
    const category = ObjType.get(petItem).category;
    return category === CategoryType.getId('kitten') ? 'Kitten' : category === CategoryType.getId('overgrown') ? 'Overgrown Cat' : 'Cat';
}

function petCoinTotal(npc: Npc): number {
    const pet = npc.namedPet;
    if (pet?.coins !== undefined) return pet.coins;
    const legacySuffix = petQualifier(npc) === 'Kitten' ? ' Kitten' : ' Cat';
    return pet && pet.sourceObj === undefined && pet.name === ObjType.get(ObjType.getId('coins')).name + legacySuffix ? 1 : 0;
}

function formatPetCoins(coins: number): string {
    if (coins === 1) return 'Coins';
    if (coins < 100) return coins + ' coins';
    if (coins < 1000) return coins + ' gp';
    if (coins < 10000) {
        const tenths = Math.floor(coins / 100);
        return Math.floor(tenths / 10) + (tenths % 10 ? '.' + (tenths % 10) : '') + 'k';
    }
    if (coins < 10000000) return Math.floor(coins / 1000) + 'k';
    return Math.floor(coins / 1000000) + 'm';
}

function petNameChange(npc: Npc, sourceId: number, amount: number): Omit<NamedPet, 'id'> | null {
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_PET_COINS) return null;
    const baseName = ObjType.get(sourceId).name;
    if (!baseName) return null;
    const qualifier = petQualifier(npc);
    const pet = npc.namedPet;
    if (pet?.noQualifier && (pet.sourceObj !== ObjType.getId('coins') || sourceId !== pet.sourceObj || petCoinTotal(npc) === MAX_PET_COINS)) {
        return null;
    }
    let name: string;
    let coins = 0;
    let noQualifier = false;
    if (sourceId === ObjType.getId('coins')) {
        const previous = petCoinTotal(npc);
        if (previous === MAX_PET_COINS) {
            name = 'Coins';
            noQualifier = true;
        } else {
            coins = previous + Math.min(amount, MAX_PET_COINS - previous);
            noQualifier = pet?.sourceObj === sourceId && pet.noQualifier === true;
            name = noQualifier ? 'Coins' : formatPetCoins(coins) + ' ' + qualifier;
        }
    } else {
        if (amount !== 1) return null;
        const legacySuffix = qualifier === 'Kitten' ? ' Kitten' : ' Cat';
        noQualifier = !!pet && (pet.sourceObj === sourceId || (pet.sourceObj === undefined && pet.name === baseName + legacySuffix));
        name = baseName + (noQualifier ? '' : ' ' + qualifier);
    }
    if (name.length > 128 || !/^[\x20-\x7e]+$/.test(name) || /@[a-z0-9]{3}@/i.test(name) || /[<>|]/.test(name)) return null;
    return { name, sourceObj: sourceId, coins, noQualifier };
}

const NpcOps: CommandHandlers = {
    [ScriptOpcode.NPC_FINDUID]: state => {
        const npcUid = state.popInt();
        const slot = npcUid & 0xffff;
        const expectedType = (npcUid >> 16) & 0xffff;
        const npc = World.getNpc(slot);

        if (!npc || npc.type !== expectedType) {
            state.pushInt(0);
            return;
        }

        state.activeNpc = npc;
        state.pointerAdd(ActiveNpc[state.intOperand]);
        state.pushInt(1);
    },

    [ScriptOpcode.NPC_ADD]: state => {
        const [coord, id, duration] = state.popInts(3);

        const position: CoordGrid = check(coord, CoordValid);
        const npcType: NpcType = check(id, NpcTypeValid);
        if (duration !== -1) {
            check(duration, DurationValid);
        }

        const npc = new Npc(position.level, position.x, position.z, npcType.size, npcType.size, EntityLifeCycle.DESPAWN, World.getNextNid(), npcType.id, npcType.blockwalk);
        World.addNpc(npc, duration);
        state.activeNpc = npc;
        state.pointerAdd(ActiveNpc[state.intOperand]);
    },

    [ScriptOpcode.NPC_ANIM]: state => {
        const delay = check(state.popInt(), NumberNotNull);
        const seq = state.popInt();

        state.activeNpc.playAnimation(seq, delay);
    },

    [ScriptOpcode.NPC_BASESTAT]: state => {
        const stat = check(state.popInt(), NpcStatValid);

        state.pushInt(state.activeNpc.baseLevels[stat]);
    },

    [ScriptOpcode.NPC_CATEGORY]: state => {
        state.pushInt(check(state.activeNpc.type, NpcTypeValid).category);
    },

    // https://x.com/JagexAsh/status/1821835323808026853
    [ScriptOpcode.NPC_COORD]: state => {
        const coord: CoordGrid = state.activeNpc;
        state.pushInt(CoordGrid.packCoord(coord.level, coord.x, coord.z));
    },

    [ScriptOpcode.NPC_DEL]: state => {
        World.removeNpc(state.activeNpc, check(state.activeNpc.type, NpcTypeValid).respawnrate);
    },

    [ScriptOpcode.NPC_DELAY]: state => {
        state.activeNpc.delayed = true;
        state.activeNpc.delayedUntil = World.currentTick + 1 + check(state.popInt(), NumberNotNull);
        state.execution = ScriptState.NPC_SUSPENDED;
    },

    [ScriptOpcode.NPC_FACESQUARE]: state => {
        const coord: CoordGrid = check(state.popInt(), CoordValid);

        state.activeNpc.faceSquare(coord.x, coord.z);
    },

    [ScriptOpcode.NPC_FINDEXACT]: state => {
        const [coord, id] = state.popInts(2);

        const position: CoordGrid = check(coord, CoordValid);
        const npcType: NpcType = check(id, NpcTypeValid);

        state.npcIterator = new NpcIterator(World.currentTick, position.level, position.x, position.z, 0, 0, NpcIteratorType.ZONE);

        for (const npc of state.npcIterator) {
            if (npc.type === npcType.id && npc.x === position.x && npc.level === position.level && npc.z === position.z) {
                state.activeNpc = npc;
                state.pointerAdd(ActiveNpc[state.intOperand]);
                state.pushInt(1);
                return;
            }
        }
        state.pushInt(0);
        return;
    },

    [ScriptOpcode.NPC_FINDHERO]: state => {
        const hash64 = state.activeNpc.heroPoints.findHero();
        if (hash64 === -1n) {
            state.pushInt(0);
            return;
        }

        const player = World.getPlayerByHash64(hash64);
        if (!player) {
            state.pushInt(0);
            return;
        }

        state.activePlayer = player;
        state.pointerAdd(ActivePlayer[state.intOperand]);
        state.pushInt(1);
    },

    [ScriptOpcode.NPC_PARAM]: state => {
        const paramType: ParamType = check(state.popInt(), ParamTypeValid);

        const npcType: NpcType = check(state.activeNpc.type, NpcTypeValid);
        if (paramType.isString()) {
            state.pushString(ParamHelper.getStringParam(paramType.id, npcType, paramType.defaultString));
        } else {
            state.pushInt(ParamHelper.getIntParam(paramType.id, npcType, paramType.defaultInt));
        }
    },

    // https://x.com/JagexAsh/status/1570357528172859392
    [ScriptOpcode.NPC_QUEUE]: state => {
        const delay = check(state.popInt(), NumberNotNull);
        const arg = state.popInt();
        const queueId = check(state.popInt(), QueueValid);

        state.activeNpc.enqueueScript(ServerTriggerType.AI_QUEUE1 + queueId - 1, delay, arg);
    },

    [ScriptOpcode.NPC_RANGE]: state => {
        const coord: CoordGrid = check(state.popInt(), CoordValid);

        const npc = state.activeNpc;
        if (coord.level !== npc.level) {
            state.pushInt(-1);
        } else {
            state.pushInt(
                CoordGrid.distanceTo(npc, {
                    x: coord.x,
                    z: coord.z,
                    width: 1,
                    length: 1
                })
            );
        }
    },

    [ScriptOpcode.NPC_SAY]: state => {
        state.activeNpc.say(state.popString());
    },

    [ScriptOpcode.NPC_SETHUNT]: state => {
        state.activeNpc.huntrange = check(state.popInt(), NumberNotNull);
    },

    [ScriptOpcode.NPC_SETHUNTMODE]: state => {
        // TODO is this authentic? or is there npc_clearhuntmode (or similar)?
        const huntTypeId = state.popInt();

        if (huntTypeId === -1) {
            state.activeNpc.huntMode = -1;
        } else {
            state.activeNpc.huntMode = check(huntTypeId, HuntTypeValid).id;
        }
    },

    // https://x.com/JagexAsh/status/1795184135327089047
    // https://x.com/JagexAsh/status/1821835323808026853
    [ScriptOpcode.NPC_SETMODE]: state => {
        const mode = check(state.popInt(), NpcModeValid);

        if (mode === NpcMode.NONE || mode === NpcMode.WANDER || mode === NpcMode.PATROL) {
            state.activeNpc.clearInteraction();
            state.activeNpc.targetOp = mode;
            if (mode === NpcMode.PATROL) {
                state.activeNpc.clearPatrol();
            }
            return;
        } else if (mode === NpcMode.NULL) {
            state.activeNpc.resetDefaults();
            return;
        }
        state.activeNpc.targetOp = mode;
        let target: Entity | null;
        if (mode >= NpcMode.OPNPC1) {
            if (state.intOperand === 0) {
                target = state._activeNpc2;
            } else {
                target = state._activeNpc;
            }
        } else if (mode >= NpcMode.OPOBJ1) {
            target = state._activeObj;
        } else if (mode >= NpcMode.OPLOC1) {
            target = state._activeLoc;
        } else {
            target = state._activePlayer;
        }

        if (target) {
            if (target instanceof Npc || target instanceof Obj || target instanceof Loc) {
                state.activeNpc.setInteraction(Interaction.SCRIPT, target, mode);
            } else {
                state.activeNpc.setInteraction(Interaction.SCRIPT, target, mode);
            }
        }
        // There wasn't an active entity to target
        else {
            state.activeNpc.resetDefaults();
            return;
        }
    },

    [ScriptOpcode.NPC_STAT]: state => {
        const stat = check(state.popInt(), NpcStatValid);

        state.pushInt(state.activeNpc.levels[stat]);
    },

    [ScriptOpcode.NPC_STATHEAL]: state => {
        const [stat, constant, percent] = state.popInts(3);

        check(stat, NpcStatValid);
        check(constant, NumberNotNull);
        check(percent, NumberNotNull);

        const npc = state.activeNpc;
        const base = npc.baseLevels[stat];
        const current = npc.levels[stat];
        const healed = current + ((constant + (base * percent) / 100) | 0);
        npc.levels[stat] = Math.min(healed, base);

        if (stat === NpcStat.HITPOINTS && npc.levels[stat] >= npc.baseLevels[stat]) {
            npc.heroPoints.clear();
        }
    },

    [ScriptOpcode.NPC_TYPE]: state => {
        state.pushInt(check(state.activeNpc.type, NpcTypeValid).id);
    },

    [ScriptOpcode.NPC_DAMAGE]: state => {
        const amount = check(state.popInt(), NumberNotNull);
        const type = check(state.popInt(), HitTypeValid);

        state.activeNpc.applyDamage(amount, type);
    },

    [ScriptOpcode.NPC_NAME]: state => {
        state.pushString(state.activeNpc.namedPet?.name ?? check(state.activeNpc.type, NpcTypeValid).name ?? 'null');
    },

    [ScriptOpcode.NPC_PETID]: state => {
        state.pushInt(state.activeNpc.namedPet?.id ?? 0);
    },

    [ScriptOpcode.NPC_PETBIND]: state => {
        const [inv, slot] = state.popInts(2);
        const player = state.activePlayer;
        const npc = state.activeNpc;
        const ownerVar = VarNpcType.getId('npc_attacking_uid');
        if (!state.pointerGet(ProtectedActivePlayer[0]) || ownerVar < 0 || npc.getVar(ownerVar) !== player.uid) {
            throw new Error('npc_petbind requires protected access to the pet owner');
        }
        const container = player.getInventory(inv);
        const item = container?.validSlot(slot) ? container.get(slot) : null;
        const petItem = ParamHelper.getIntParam(ParamType.getId('pet_item_id'), NpcType.get(npc.type), -1);
        if (!item || item.count !== 1 || item.id !== petItem || NpcType.get(npc.type).category !== CategoryType.getId('petcat')) {
            throw new Error('npc_petbind requires the matching individual pet item');
        }
        npc.namedPet = item.pets?.[0] ?? null;
    },

    [ScriptOpcode.NPC_PETNAME]: state => {
        const [sourceId, amount] = state.popInts(2);
        state.pushString(petNameChange(state.activeNpc, sourceId, amount)?.name ?? '');
    },

    [ScriptOpcode.NPC_PETHAT]: state => {
        const hat = state.popInt();
        const player = state.activePlayer;
        const npc = state.activeNpc;
        const ownerVar = VarNpcType.getId('npc_attacking_uid');
        const hats = ['red_partyhat', 'yellow_partyhat', 'blue_partyhat', 'green_partyhat', 'purple_partyhat', 'white_partyhat'];
        const pets = player.getInventory(InvType.getId('pets'));
        const record = npc.namedPet;
        const petItem = ParamHelper.getIntParam(ParamType.getId('pet_item_id'), NpcType.get(npc.type), -1);
        const slot = record ? (pets?.items.findIndex(item => item?.id === petItem && item.count === 1 && item.pets?.[0] === record) ?? -1) : -1;
        if (
            !state.pointerGet(ProtectedActivePlayer[0]) ||
            ownerVar < 0 ||
            npc.getVar(ownerVar) !== player.uid ||
            !npc.isActive ||
            World.getNpc(npc.nid) !== npc ||
            npc.level !== player.level ||
            NpcType.get(npc.type).category !== CategoryType.getId('petcat') ||
            !record ||
            slot < 0 ||
            !hats.some(name => ObjType.getId(name) === hat)
        ) {
            throw new Error('npc_pethat requires an owned named pet and a partyhat');
        }
        record.hat = hat;
        pets!.set(slot, pets!.get(slot)!);
    },

    [ScriptOpcode.NPC_PETLOCKED]: state => {
        state.pushInt(state.activeNpc.namedPet?.noQualifier ? 1 : 0);
    },

    [ScriptOpcode.NPC_PETCOINS]: state => {
        state.pushInt(petCoinTotal(state.activeNpc));
    },

    [ScriptOpcode.PET_COIN_AMOUNT]: state => {
        const input = state.popString();
        state.pushInt(/^[0-9]+$/.test(input) ? Math.min(Number(input), MAX_PET_COINS) : 0);
    },

    [ScriptOpcode.NPC_NAMEPET]: state => {
        const [sourceId, sourceSlot, requested] = state.popInts(3);
        const name = state.popString();
        const player = state.activePlayer;
        const npc = state.activeNpc;
        const ownerVar = VarNpcType.getId('npc_attacking_uid');
        if (!state.pointerGet(ProtectedActivePlayer[0])) {
            throw new Error('npc_namepet requires protected player access');
        }
        const inv = player.getInventory(InvType.INV);
        const pets = player.getInventory(InvType.getId('pets'));
        const source = inv?.validSlot(sourceSlot) ? inv.get(sourceSlot) : null;
        const npcType = NpcType.get(npc.type);
        const petItem = ParamHelper.getIntParam(ParamType.getId('pet_item_id'), npcType, -1);
        if (
            !source ||
            source.id !== sourceId ||
            source.count < 1 ||
            !pets ||
            petItem < 0 ||
            ownerVar < 0 ||
            npc.getVar(ownerVar) !== player.uid ||
            !npc.isActive ||
            World.getNpc(npc.nid) !== npc ||
            npcType.category !== CategoryType.getId('petcat') ||
            npc.level !== player.level
        ) {
            state.pushInt(0);
            return;
        }
        if (!Number.isInteger(requested) || requested <= 0 || requested > MAX_PET_COINS) {
            state.pushInt(0);
            return;
        }
        const coinOffering = sourceId === ObjType.getId('coins');
        let amount = coinOffering ? Math.min(requested, source.count) : requested;
        const previousCoins = petCoinTotal(npc);
        if (coinOffering && previousCoins < MAX_PET_COINS) amount = Math.min(amount, MAX_PET_COINS - previousCoins);
        const change = petNameChange(npc, sourceId, amount);
        if (!change || name !== change.name) {
            state.pushInt(0);
            return;
        }
        const petId = npc.namedPet?.id ?? 0;
        const petSlot = pets.items.findIndex(item => item?.id === petItem && item.count === 1 && (petId ? item.pets?.[0]?.id === petId : !item.pets));
        if (petSlot < 0 || (!petId && player.nextNamedPetId >= 0x7fffffff)) {
            state.pushInt(0);
            return;
        }
        const item = pets.get(petSlot)!;
        const record: NamedPet = item.pets?.[0] ?? { id: player.nextNamedPetId, name };
        if (inv!.remove(sourceId, amount, sourceSlot) !== amount) {
            state.pushInt(0);
            return;
        }
        if (!petId) player.nextNamedPetId++;
        Object.assign(record, change);
        item.pets = [record];
        pets.set(petSlot, item);
        npc.namedPet = record;
        state.pushInt(1);
    },

    [ScriptOpcode.NPC_UID]: state => {
        state.pushInt(state.activeNpc.uid);
    },

    [ScriptOpcode.NPC_SETTIMER]: state => {
        state.activeNpc.setTimer(check(state.popInt(), NumberNotNull));
    },

    [ScriptOpcode.SPOTANIM_NPC]: state => {
        const delay = check(state.popInt(), NumberNotNull);
        const height = check(state.popInt(), NumberNotNull);
        const spotanimType: SpotanimType = check(state.popInt(), SpotAnimTypeValid);

        state.activeNpc.spotanim(spotanimType.id, height, delay);
    },

    [ScriptOpcode.NPC_HUNT]: state => {
        const [coord, distance, checkVis] = state.popInts(3);

        const position: CoordGrid = check(coord, CoordValid);
        // const npcType: NpcType = check(npc, NpcTypeValid);
        check(distance, NumberNotNull);
        const huntvis: HuntVis = check(checkVis, HuntVisValid);

        let closestNpc: Npc | null = null;
        let closestDistance = Number.MAX_SAFE_INTEGER;

        const npcs = new NpcHuntAllCommandIterator(World.currentTick, position.level, position.x, position.z, distance, huntvis);

        for (const npc of npcs) {
            if (npc) {
                // Picks the smallest euclidean distance
                const npcDistance = CoordGrid.euclideanSquaredDistance(position, npc);
                if (npcDistance <= closestDistance) {
                    closestNpc = npc;
                    closestDistance = npcDistance;
                }
            }
        }
        if (!closestNpc) {
            state.pushInt(0);
            return;
        }

        state.activeNpc = closestNpc;
        state.pointerAdd(ActiveNpc[state.intOperand]);
        state.pushInt(1);
    },

    // https://x.com/JagexAsh/status/1796460129430433930
    // https://x.com/JagexAsh/status/1821236327150710829
    [ScriptOpcode.NPC_HUNTALL]: state => {
        const [coord, distance, checkVis] = state.popInts(3);

        const position: CoordGrid = check(coord, CoordValid);
        check(distance, NumberNotNull);
        const huntvis: HuntVis = check(checkVis, HuntVisValid);

        state.npcIterator = new NpcHuntAllCommandIterator(World.currentTick, position.level, position.x, position.z, distance, huntvis);
    },

    // https://x.com/JagexAsh/status/1796460129430433930
    [ScriptOpcode.NPC_FIND]: state => {
        const [coord, npc, distance, checkVis] = state.popInts(4);

        const position: CoordGrid = check(coord, CoordValid);
        const npcType: NpcType = check(npc, NpcTypeValid);
        check(distance, NumberNotNull);
        const huntvis: HuntVis = check(checkVis, HuntVisValid);

        let closestNpc;
        let closestDistance = Number.MAX_SAFE_INTEGER;

        const npcs = new NpcIterator(World.currentTick, position.level, position.x, position.z, distance, huntvis, NpcIteratorType.DISTANCE);

        for (const npc of npcs) {
            if (npc && npc.type === npcType.id) {
                // Picks the smallest euclidean distance
                const npcDistance = CoordGrid.euclideanSquaredDistance(position, npc);
                if (npcDistance <= closestDistance) {
                    closestNpc = npc;
                    closestDistance = npcDistance;
                }
            }
        }
        if (!closestNpc) {
            state.pushInt(0);
            return;
        }

        state.activeNpc = closestNpc;
        state.pointerAdd(ActiveNpc[state.intOperand]);
        state.pushInt(1);
    },

    [ScriptOpcode.NPC_FINDCAT]: state => {
        const [coord, npcCategory, distance, checkVis] = state.popInts(4);

        const position: CoordGrid = check(coord, CoordValid);
        check(npcCategory, CategoryTypeValid);
        check(distance, NumberNotNull);
        const huntvis: HuntVis = check(checkVis, HuntVisValid);

        let closestNpc;
        let closestDistance = Number.MAX_SAFE_INTEGER;

        const npcs = new NpcIterator(World.currentTick, position.level, position.x, position.z, distance, huntvis, NpcIteratorType.DISTANCE);

        for (const npc of npcs) {
            if (npc && NpcType.get(npc.type).category === npcCategory) {
                // Picks the smallest euclidean distance
                const npcDistance = CoordGrid.euclideanSquaredDistance(position, npc);
                if (npcDistance <= closestDistance) {
                    closestNpc = npc;
                    closestDistance = npcDistance;
                }
            }
        }
        if (!closestNpc) {
            state.pushInt(0);
            return;
        }

        state.activeNpc = closestNpc;
        state.pointerAdd(ActiveNpc[state.intOperand]);
        state.pushInt(1);
    },

    // https://x.com/JagexAsh/status/1796878374398246990
    [ScriptOpcode.NPC_FINDALLANY]: state => {
        const [coord, distance, checkVis] = state.popInts(3);

        const position: CoordGrid = check(coord, CoordValid);
        check(distance, NumberNotNull);
        const huntvis: HuntVis = check(checkVis, HuntVisValid);

        state.npcIterator = new NpcIterator(World.currentTick, position.level, position.x, position.z, distance, huntvis, NpcIteratorType.DISTANCE);
    },

    [ScriptOpcode.NPC_FINDALL]: state => {
        const [coord, npc, distance, checkVis] = state.popInts(4);

        const position: CoordGrid = check(coord, CoordValid);
        check(distance, NumberNotNull);
        const npcType: NpcType = check(npc, NpcTypeValid);
        const huntvis: HuntVis = check(checkVis, HuntVisValid);

        state.npcIterator = new NpcIterator(World.currentTick, position.level, position.x, position.z, distance, huntvis, NpcIteratorType.DISTANCE, npcType);
    },

    [ScriptOpcode.NPC_FINDALLZONE]: state => {
        const coord: CoordGrid = check(state.popInt(), CoordValid);

        state.npcIterator = new NpcIterator(World.currentTick, coord.level, coord.x, coord.z, 0, 0, NpcIteratorType.ZONE);
    },

    [ScriptOpcode.NPC_FINDNEXT]: state => {
        const result = state.npcIterator?.next();
        if (!result || result.done) {
            // no more npcs in zone
            state.pushInt(0);
            return;
        }

        state.activeNpc = result.value;
        state.pointerAdd(ActiveNpc[state.intOperand]);
        state.pushInt(1);
    },

    [ScriptOpcode.NPC_TELE]: state => {
        const coord: CoordGrid = check(state.popInt(), CoordValid);

        state.activeNpc.teleport(coord.x, coord.z, coord.level);
    },

    // https://x.com/JagexAsh/status/1821835323808026853
    // https://x.com/JagexAsh/status/1780932943038345562
    [ScriptOpcode.NPC_WALK]: state => {
        const coord: CoordGrid = check(state.popInt(), CoordValid);

        state.activeNpc.queueWaypoint(coord.x, coord.z);
    },

    [ScriptOpcode.NPC_CHANGETYPE]: state => {
        const [id, duration] = state.popInts(2);
        const npcType: number = check(id, NpcTypeValid).id;
        check(duration, DurationValid);

        state.activeNpc.changeType(npcType, duration);
    },

    [ScriptOpcode.NPC_CHANGETYPE_KEEPALL]: state => {
        const [id, duration] = state.popInts(2);
        const npcType: number = check(id, NpcTypeValid).id;
        check(duration, DurationValid);

        state.activeNpc.changeType(npcType, duration, false);
    },

    [ScriptOpcode.NPC_GETMODE]: state => {
        state.pushInt(state.activeNpc.targetOp);
    },

    // https://x.com/JagexAsh/status/1704492467226091853
    [ScriptOpcode.NPC_HEROPOINTS]: state => {
        state.activeNpc.heroPoints.addHero(state.activePlayer.hash64, check(state.popInt(), NumberNotNull));
    },

    // https://x.com/JagexAsh/status/1780932943038345562
    [ScriptOpcode.NPC_WALKTRIGGER]: state => {
        const [queueId, arg] = state.popInts(2);

        check(queueId, QueueValid);

        state.activeNpc.walktrigger = queueId - 1;
        state.activeNpc.walktriggerArg = arg;
    },

    [ScriptOpcode.NPC_STATADD]: state => {
        const [stat, constant, percent] = state.popInts(3);

        check(stat, NpcStatValid);
        check(constant, NumberNotNull);
        check(percent, NumberNotNull);

        const npc = state.activeNpc;
        const base = npc.baseLevels[stat];
        const current = npc.levels[stat];
        const added = current + ((constant + (base * percent) / 100) | 0);
        npc.levels[stat] = Math.min(added, 255);
    },

    [ScriptOpcode.NPC_STATSUB]: state => {
        const [stat, constant, percent] = state.popInts(3);

        check(stat, NpcStatValid);
        check(constant, NumberNotNull);
        check(percent, NumberNotNull);

        const npc = state.activeNpc;
        const base = npc.baseLevels[stat];
        const current = npc.levels[stat];
        const subbed = current - ((constant + (base * percent) / 100) | 0);
        npc.levels[stat] = Math.max(subbed, 0);
    },

    // https://twitter.com/JagexAsh/status/1614498680144527360
    [ScriptOpcode.NPC_ATTACKRANGE]: state => {
        state.pushInt(check(state.activeNpc.type, NpcTypeValid).attackrange);
    },

    // https://x.com/JagexAsh/status/1821492251429679257
    [ScriptOpcode.NPC_HASOP]: state => {
        const op = state.popInt();

        check(op, NumberNotNull);

        const npcType: NpcType = NpcType.get(state.activeNpc.type);

        if (!npcType.op) {
            state.pushInt(0);
            return;
        }

        state.pushInt(npcType.op[op - 1] ? 1 : 0);
    },

    // https://x.com/JagexAsh/status/1432296606376906752
    [ScriptOpcode.NPC_ARRIVEDELAY]: state => {
        if (state.activeNpc.lastMovement < World.currentTick - 1) {
            return;
        }
        // If npc moved 1 tick ago, delay for 1 tick. If npc moved this tick, delay for 2 ticks
        state.activeNpc.delayed = true;
        if (state.activeNpc.lastMovement === World.currentTick - 1) {
            state.activeNpc.delayedUntil = World.currentTick + 1;
        } else {
            state.activeNpc.delayedUntil = World.currentTick + 2;
        }

        state.execution = ScriptState.NPC_SUSPENDED;
    },
    [ScriptOpcode.NPC_INRANGE]: state => {
        state.pushInt(state.activeNpc.targetWithinMaxRange() ? 1 : 0);
    },

    [ScriptOpcode.NPC_DESTINATION]: state => {
        if (!state.activeNpc.hasWaypoints()) {
            state.pushInt(state.activeNpc.coord);
            return;
        }
        state.pushInt(state.activeNpc.waypoints[0]);
    }
};

export default NpcOps;
