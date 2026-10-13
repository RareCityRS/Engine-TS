import Packet from '#/io/Packet.js';
import ServerGameMessageEncoder from '#/network/game/server/ServerGameMessageEncoder.js';
import ServerGameProt from '#/network/game/server/ServerGameProt.js';
import PStringDialog from '#/network/game/server/model/PStringDialog.js';

export default class PStringDialogEncoder extends ServerGameMessageEncoder<PStringDialog> {
    prot = ServerGameProt.P_STRINGDIALOG;

    encode(buf: Packet, message: PStringDialog): void {
        buf.p4(message.requestId);
        buf.pjstr(message.prompt);
    }
}
