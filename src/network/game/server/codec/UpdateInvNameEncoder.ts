import Packet from '#/io/Packet.js';
import ServerGameMessageEncoder from '#/network/game/server/ServerGameMessageEncoder.js';
import ServerGameProt from '#/network/game/server/ServerGameProt.js';
import UpdateInvName from '#/network/game/server/model/UpdateInvName.js';

export default class UpdateInvNameEncoder extends ServerGameMessageEncoder<UpdateInvName> {
    prot = ServerGameProt.UPDATE_INV_NAME;

    encode(buf: Packet, message: UpdateInvName): void {
        buf.p2(message.component);
        buf.p2(message.slot);
        buf.pjstr(message.name);
    }
}
