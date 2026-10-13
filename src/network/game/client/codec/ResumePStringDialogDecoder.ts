import Packet from '#/io/Packet.js';
import ClientGameMessageDecoder from '#/network/game/client/ClientGameMessageDecoder.js';
import ClientGameProt from '#/network/game/client/ClientGameProt.js';
import ResumePStringDialog from '#/network/game/client/model/ResumePStringDialog.js';

export default class ResumePStringDialogDecoder extends ClientGameMessageDecoder<ResumePStringDialog> {
    prot = ClientGameProt.RESUME_P_STRINGDIALOG;

    decode(buf: Packet, length: number): ResumePStringDialog {
        if (length < 5 || length > 133) {
            return new ResumePStringDialog(0, null);
        }
        const requestId = buf.g4s();
        let input = '';
        for (let i = 4; i < length - 1; i++) {
            const value = buf.g1();
            if (value < 32 || value > 126) {
                return new ResumePStringDialog(requestId, null);
            }
            input += String.fromCharCode(value);
        }
        return new ResumePStringDialog(requestId, buf.g1() === 10 ? input : null);
    }
}
