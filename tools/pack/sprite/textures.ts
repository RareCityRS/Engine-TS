import fs from 'fs';

import FileStream from '#/io/FileStream.js';
import Packet from '#/io/Packet.js';
import { convertImage } from '#tools/pack/PixPack.js';
import Environment from '#/util/Environment.js';
import Jagfile from '#/io/Jagfile.js';
import { TexturePack } from '#tools/pack/PackFile.js';
import { shouldBuildFile, shouldBuildFileAny } from '#tools/pack/PackFile.js';

const TEXTURE_ARCHIVE_CRC = {
    stock: 915347346,
    frostedPond: -125275577
};
const STOCK_TEXTURE_COUNT = 50;
const TEXTURE_CAPACITY = 51;

export async function packClientTexture(cache: FileStream) {
    const textureCount = TexturePack.max;
    if (textureCount < STOCK_TEXTURE_COUNT || textureCount > TEXTURE_CAPACITY || TexturePack.size !== textureCount) {
        throw new Error('Textures require contiguous IDs from 0 through 49 or 50.');
    }

    const rebuild =
        shouldBuildFileAny(`${Environment.build.srcDir}/textures`, 'data/pack/client/textures') ||
        shouldBuildFile(`${Environment.build.srcDir}/pack/texture.pack`, 'data/pack/client/textures') ||
        shouldBuildFileAny('tools/pack/sprite', 'data/pack/client/textures') ||
        shouldBuildFile('tools/pack/PixPack.ts', 'data/pack/client/textures');

    if (!rebuild && cache.has(0, 6)) {
        return;
    }

    if (rebuild) {
        const index = Packet.alloc(3);

        const all = [];
        for (let id = 0; id < textureCount; id++) {
            all.push(await convertImage(index, `${Environment.build.srcDir}/textures`, TexturePack.getById(id)));
        }

        const textures = Jagfile.new();
        for (let id = 0; id < all.length; id++) {
            textures.write(`${id}.dat`, all[id]);
        }
        textures.write('index.dat', index);
        textures.save('data/pack/client/textures');
    }

    const packed = fs.readFileSync('data/pack/client/textures');
    const expectedCrc = textureCount === STOCK_TEXTURE_COUNT ? TEXTURE_ARCHIVE_CRC.stock : TEXTURE_ARCHIVE_CRC.frostedPond;
    if (Environment.build.verify && !Packet.checkcrc(packed, 0, packed.length, expectedCrc)) {
        throw new Error('textures checksum mismatch!\nYou can disable this safety check by setting BUILD_VERIFY=false');
    }

    cache.write(0, 6, packed);
}
