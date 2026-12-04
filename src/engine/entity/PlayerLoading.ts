import InvType from '#/cache/config/InvType.js';
import { NetworkPlayer } from '#/engine/entity/NetworkPlayer.js';
import Player, { getExpByLevel, getLevelByExp } from '#/engine/entity/Player.js';
import { PlayerStat } from '#/engine/entity/PlayerStat.js';
import { NamedPet } from '#/engine/Inventory.js';
import World from '#/engine/World.js';
import Packet from '#/io/Packet.js';
import ClientSocket from '#/server/ClientSocket.js';
import { fromBase37, toBase37 } from '#/util/JString.js';

export class PlayerLoading {
    public static readonly SAV_MAGIC: number = 0x2004;
    public static readonly SAV_VERSION: number = 11;

    static verify(sav: Packet) {
        if (sav.data.length < 8) {
            return false;
        }

        sav.pos = 0;
        if (sav.g2() !== PlayerLoading.SAV_MAGIC) {
            return false;
        }

        const version = sav.g2();
        if (version !== PlayerLoading.SAV_VERSION) {
            return false;
        }

        sav.pos = sav.data.length - 4;
        const crc = sav.g4s();
        return crc === Packet.getcrc(sav.data, 0, sav.data.length - 4);
    }

    static load(name: string, sav: Packet, client: ClientSocket | null) {
        const hash64 = toBase37(name); // username or email.
        const name37 = toBase37(name); // always username.
        const safeName = fromBase37(name37); // always safe username.

        const player = client ? new NetworkPlayer(safeName, name37, hash64, client) : new Player(safeName, name37, hash64);

        player.lastConnected = World.currentTick;
        player.lastResponse = World.currentTick;

        if (sav.data.length === 0) {
            for (let i = 0; i < 21; i++) {
                player.stats[i] = 0;
                player.baseLevels[i] = 1;
                player.levels[i] = 1;
            }

            // hitpoints starts at level 10
            player.stats[PlayerStat.HITPOINTS] = getExpByLevel(10);
            player.baseLevels[PlayerStat.HITPOINTS] = 10;
            player.levels[PlayerStat.HITPOINTS] = 10;
            return player;
        }

        sav.pos = 0;
        if (sav.data.length < 8 || sav.g2() !== PlayerLoading.SAV_MAGIC) {
            throw new Error('Invalid save file');
        }

        const version = sav.g2();
        if (version !== PlayerLoading.SAV_VERSION) {
            throw new Error('Unsupported save version');
        }

        sav.pos = sav.data.length - 4;
        const crc = sav.g4s();
        if (crc != Packet.getcrc(sav.data, 0, sav.data.length - 4)) {
            throw new Error('Incorrect save checksum');
        }

        sav.pos = 4;
        player.x = sav.g2();
        player.z = sav.g2();
        player.level = sav.g1();
        for (let i = 0; i < 7; i++) {
            player.body[i] = sav.g1();
            if (player.body[i] === 255) {
                player.body[i] = -1;
            }
        }
        for (let i = 0; i < 5; i++) {
            player.colors[i] = sav.g1();
        }
        player.gender = sav.g1();
        player.runenergy = sav.g2();
        if (version >= 2) {
            // oops playtime overflow
            player.playtime = sav.g4s();
        } else {
            player.playtime = sav.g2();
        }

        for (let i = 0; i < 21; i++) {
            player.stats[i] = sav.g4s();
            player.baseLevels[i] = getLevelByExp(player.stats[i]);
            player.levels[i] = sav.g1();
        }

        const varpCount = sav.g2();
        if (version >= 7) {
            for (let i = 0; i < varpCount; i++) {
                const id = sav.g2();
                player.vars[id] = sav.gVarInt();
            }
        } else {
            for (let i = 0; i < varpCount; i++) {
                player.vars[i] = sav.g4s();
            }
        }

        const invCount = sav.g1();
        for (let i = 0; i < invCount; i++) {
            const type = sav.g2();
            const invType = InvType.get(type);
            const size = version >= 5 ? sav.g2() : invType.size;

            const objs = [];
            for (let slot = 0; slot < size; slot++) {
                const id = sav.g2() - 1;
                if (id === -1) {
                    continue;
                }

                let count = sav.g1();
                if (count === 255) {
                    count = sav.g4s();
                }

                objs.push({ slot, id, count });
            }

            if (invType.scope === InvType.SCOPE_PERM) {
                const inv = player.getInventory(type);
                if (inv) {
                    for (const obj of objs) {
                        inv.set(obj.slot, { id: obj.id, count: obj.count });
                    }
                }
            }
        }

        // afk zones
        if (version >= 3) {
            const afkZones: number = sav.g1();
            for (let index: number = 0; index < afkZones; index++) {
                player.afkZones[index] = sav.g4s();
            }
            player.lastAfkZone = sav.g2();
        }

        // chat modes
        if (version >= 4) {
            const packedChatModes = sav.g1();
            player.publicChat = (packedChatModes >> 4) & 0b11;
            player.privateChat = (packedChatModes >> 2) & 0b11;
            player.tradeDuel = packedChatModes & 0b11;
        }

        // last login info
        if (version >= 6) {
            player.lastLoginTime = sav.g8();
        }

        if (version >= 8) {
            player.nextNamedPetId = sav.g4s();
            const slots = sav.g2();
            const ids = new Set<number>();
            for (let i = 0; i < slots; i++) {
                const inventory = player.invs.get(sav.g2());
                const slot = sav.g2();
                const count = sav.g4s();
                const item = inventory?.validSlot(slot) ? inventory.get(slot) : null;
                if (!item || item.pets || count <= 0 || count !== item.count || count > sav.available / (version >= 10 ? 17 : version >= 9 ? 15 : 6)) {
                    throw new Error('Invalid named pet inventory data');
                }
                const pets: NamedPet[] = [];
                for (let j = 0; j < count; j++) {
                    const id = sav.g4s();
                    const name = sav.gjstr();
                    if (id <= 0 || id >= player.nextNamedPetId || ids.has(id) || !/^[\x20-\x7e\xa0-\xff]{1,128}$/.test(name)) {
                        throw new Error('Invalid named pet identity');
                    }
                    ids.add(id);
                    const pet: NamedPet = { id, name };
                    if (version >= 9) {
                        const sourceObj = sav.g4s();
                        const coins = sav.g4s();
                        const noQualifier = sav.g1();
                        if (sourceObj < -1 || coins < 0 || noQualifier > 1) {
                            throw new Error('Invalid named pet naming data');
                        }
                        if (sourceObj >= 0) pet.sourceObj = sourceObj;
                        if (coins > 0) pet.coins = coins;
                        if (noQualifier === 1) pet.noQualifier = true;
                    }
                    if (version >= 10) {
                        const hat = sav.g2() - 1;
                        if (hat !== -1 && ![1038, 1040, 1042, 1044, 1046, 1048].includes(hat)) {
                            throw new Error('Invalid named pet partyhat');
                        }
                        if (hat !== -1) pet.hat = hat;
                    }
                    pets.push(pet);
                }
                item.pets = pets;
            }
            if (player.nextNamedPetId < 1 || sav.pos !== sav.data.length - 4) {
                throw new Error('Invalid named pet save data');
            }
        }

        player.combatLevel = player.getCombatLevel();

        return player;
    }
}
