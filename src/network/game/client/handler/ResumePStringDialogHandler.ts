import Player from '#/engine/entity/Player.js';
import ScriptState from '#/engine/script/ScriptState.js';
import ClientGameMessageHandler from '#/network/game/client/ClientGameMessageHandler.js';
import ResumePStringDialog from '#/network/game/client/model/ResumePStringDialog.js';

export default class ResumePStringDialogHandler extends ClientGameMessageHandler<ResumePStringDialog> {
    handle(message: ResumePStringDialog, player: Player): boolean {
        const state = player.activeScript;
        if (player.requestModalClose || !state || state.execution !== ScriptState.STRINGDIALOG || state.stringDialogId !== message.requestId || message.input === null) {
            return false;
        }
        state.stringDialogId = 0;
        state.pushString(message.input);
        player.executeScript(state, true, true);
        return true;
    }
}
