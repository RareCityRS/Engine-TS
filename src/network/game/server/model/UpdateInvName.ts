import ServerGameMessage from '#/network/game/server/ServerGameMessage.js';

export default class UpdateInvName extends ServerGameMessage {
    constructor(
        readonly component: number,
        readonly slot: number,
        readonly name: string
    ) {
        super();
    }
}
