import ServerGameMessage from '#/network/game/server/ServerGameMessage.js';

export default class PStringDialog extends ServerGameMessage {
    constructor(
        readonly requestId: number,
        readonly prompt: string
    ) {
        super();
    }
}
