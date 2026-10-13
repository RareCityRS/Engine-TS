import ServerGameMessage from '#/network/game/server/ServerGameMessage.js';

export default class NpcName extends ServerGameMessage {
    constructor(
        readonly nid: number,
        readonly name: string,
        readonly hat: number = -1
    ) {
        super();
    }
}
