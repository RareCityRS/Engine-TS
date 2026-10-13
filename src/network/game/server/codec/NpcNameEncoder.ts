import Packet from '#/io/Packet.js';
import ServerGameMessageEncoder from '#/network/game/server/ServerGameMessageEncoder.js';
import ServerGameProt from '#/network/game/server/ServerGameProt.js';
import NpcName from '#/network/game/server/model/NpcName.js';

export default class NpcNameEncoder extends ServerGameMessageEncoder<NpcName> {
    prot = ServerGameProt.NPC_NAME;

    encode(buf: Packet, message: NpcName): void {
        buf.p2(message.nid);
        buf.pjstr(message.name);
        buf.p2(message.hat + 1);
    }
}
