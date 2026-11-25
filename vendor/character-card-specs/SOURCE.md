# Source

`core/` and `app-readers/` hold the `dist/` of `packages/ts/core/` and `packages/ts/app-readers/` built from commit `7344f8e` of the character-card-specs repository (`dist/` is built from `src/`, not kept in that repository), with their `package.json` and the repository's LICENSE, copied by `pnpm vendor-specs`. MIT (LICENSE in each). A test-only build: tests import it by relative path; it is not a workspace package and not bundled. Do not edit by hand; run the script again.

## Files

| File | sha256 |
|---|---|
| `core/LICENSE` | `3e410525d8fd18ddc3bfaa0c8f7cc5bc3ac63edb8a4c5edc7aa0857063991344` |
| `core/dist/base64.d.ts` | `3759baaa3cd556532966d611dca0a671b4d205fb1dde701fdddeae0cc0453e71` |
| `core/dist/base64.js` | `375b47589f6077a5dd33a0c1b0e67eb30f9d578cf551bcd025ac1b089804e657` |
| `core/dist/charx.d.ts` | `2cfa9bb308476400ba29a7af5c91dbd86fc82633f44a8063b530f68dca111c99` |
| `core/dist/charx.js` | `4991d61edda7dcd8a987a6fc7b51f773a503a2c22f860e4a3360c695bf46d56a` |
| `core/dist/decorators.d.ts` | `bc8e13aec91c57c413caa33b2d8ae2adb5dc20dd7181e076617814fdaed2e0a9` |
| `core/dist/decorators.js` | `f89d43b19ecbb1becceb7574458faa033538ae5bf095de744ffd87ed5bb35e6c` |
| `core/dist/detect.d.ts` | `8aef74314694ecdad1b307e0cff6f5143ca222a5c74f2832d0159f67cf4e9fb2` |
| `core/dist/detect.js` | `01f9f691f2063a521be13236d9587f7356431272be6b55933db7aa3b5d1ead43` |
| `core/dist/index.d.ts` | `756982ae36274a1fcb12622d2d9875b03e347ea3177902bdb1501c0d14b532a2` |
| `core/dist/index.js` | `362a1f6e0b35814b350e2ced116ff5cf3cc830b6732e64739f4b47194a2fc04e` |
| `core/dist/json.d.ts` | `1753b7f48e7f2ec8d64cd49bf9a61c3452ad7dfe56cbb35bc77bad013510aaee` |
| `core/dist/json.js` | `2edb8fb78632b6a981525012bdaaccbdc46dde7c8c5295efcf630febf573104d` |
| `core/dist/lorebook.d.ts` | `24e06ad3a267e6d6c117b620143d94aa734783c12443bc580c507fda2d9527b4` |
| `core/dist/lorebook.js` | `b2750b46529b967f84ec02a1aa815029d3024cba16f5836569ee45849059fc7e` |
| `core/dist/losses.d.ts` | `638c740a31db81e50098e829c5923cec70d0255cf0c0728afe058f4dc30d9522` |
| `core/dist/losses.js` | `6a255eebf1522b34df25c12cbeb548d0188eb53faf9d9213d5194e9897546672` |
| `core/dist/png.d.ts` | `65f5a3ad4c87ec818394fbd62d0409875acfcb4756f41062d2daee7c6121f4af` |
| `core/dist/png.js` | `61e514b5e72081276f8e24f2448bab4b881730cd391b724c2ea58099c3c7ee2b` |
| `core/dist/read.d.ts` | `13f085e0adfcc28641ae202252276d43350ad51664dc8f7ce23e82975b692609` |
| `core/dist/read.js` | `e632fccd42490def83aab535fac8eebf0c61ff6db138c57f48bef07a6f279d9c` |
| `core/dist/schemas/v1/card.schema.json` | `03bc915ae77d9f2c9fd5dbc4ecc02d5b916b47bd4e21dfb4d44a65d621fa8733` |
| `core/dist/schemas/v2/card.schema.json` | `fc75440da79a16a6290c337adf1fd4868ef9be5dbec011f3eb37104ee7e3f5df` |
| `core/dist/schemas/v3/card.schema.json` | `fcab19fbd058f98dc6eb617e754a074db8873a03a07b975f5b065e912c21a506` |
| `core/dist/schemas/v3/lorebook.schema.json` | `696f6d4ac969ce9c444b9d790eb902f5f450289e1ff89c2935eac4f73719f256` |
| `core/dist/schemas/v3.1/card.schema.json` | `236f7a69f11542c50cf53ccbb451bc89bff223600b32f93380c241d51e6d9423` |
| `core/dist/schemas/v4/card.schema.json` | `3e7fc2372ba63b1c071d88805d9314b71b472d59490e2d17e258126d6c7bce83` |
| `core/dist/schemas/v4/lorebook.schema.json` | `3bd32f1e588251bc85cfe9953a2cc06520d44fe7783793c8bc32d4f75d23fa8c` |
| `core/dist/types.d.ts` | `50c3ebd3bfa7bf7d3c5fd4cbf361b1862a5fe58495c1bfbf285a6ce116d44882` |
| `core/dist/types.js` | `476a31d54cab2a6ccbc5870fb585fd426c5d3fbd61dce2a82c0b5101c170d93e` |
| `core/dist/v3.d.ts` | `fec1b09afefe1a641eef950dbd65997cb56018866ef31e20818809e9d456d32d` |
| `core/dist/v3.js` | `6ac89d9671bd13cde8e1b4719d261c9bd708affdbe0439f08285f03ee4a94cf1` |
| `core/dist/v4.d.ts` | `6d861c46c061750f628de1d5b5229a94b505cd8e50b59441c04ed35771568fd0` |
| `core/dist/v4.js` | `ed72c82f14e3e6bd71d01f623c417fe483995b2d1e054dc67e8e1defeb2ea564` |
| `core/dist/validate.d.ts` | `e1358b5d95628c186f60dfd9e1933561bd47993a2ecbdf5cd93ef9d5d34d6b94` |
| `core/dist/validate.js` | `fa288c7ae61900bf44041d80323794ebf2d8149576bec7f23b219b34f0b7bd1a` |
| `core/dist/write.d.ts` | `988c2b6d19449ebf195ec4172bd796dfcc95bb43ade4bc3e1bdf0006eb3ef2e9` |
| `core/dist/write.js` | `8f394047e9fd66d35f00c2b6ab91a5d057f61b29ee7a5773165d2981e9d8efbf` |
| `core/package.json` | `3592535c10b5c43fb93ee93793f273b000790e3021ae70f2590e1c1d2f9330e1` |
| `app-readers/LICENSE` | `3e410525d8fd18ddc3bfaa0c8f7cc5bc3ac63edb8a4c5edc7aa0857063991344` |
| `app-readers/dist/agnai.d.ts` | `6394b734b9bbe4abdb68ee7b4785bffef7e8434cece3bffdb8710d6030034776` |
| `app-readers/dist/agnai.js` | `7712ed8a6da232f62815a696fd6945634f17ffdd2ea0eee04008337f710ce019` |
| `app-readers/dist/base64.d.ts` | `fd7a7eaa3f394cdadd9639e80d2c07b534fdfe114d2969f21e566d5681a3d8a8` |
| `app-readers/dist/base64.js` | `fa776abd340a63b7b583e9cd8e96e1dda5f409897989c785103d8f68852ce307` |
| `app-readers/dist/byaf.d.ts` | `620446f2fc5d7781c985ca3f1a7756decd23e4d3d06c367df4241a7baddd02be` |
| `app-readers/dist/byaf.js` | `56729d8596cd2ff2ae1fc10f2eba8933e155cb45a09e66c75ddfe47896803ef2` |
| `app-readers/dist/charx.d.ts` | `2768971b81a43554d2a28f5d2e921647a06ee14e7d9924f9b035a67b11635b91` |
| `app-readers/dist/charx.js` | `f2968a2d66355b2d45669973df69d5649d5f0b84b8c69ee5bf00a7d182a77d27` |
| `app-readers/dist/detect.d.ts` | `a9fa0c3b2efdbbca3643ce1e727dc7085f5691342645b188b80b1ee6b16ca031` |
| `app-readers/dist/detect.js` | `85cf7e13d085deb3b44d6577e72da9df7c8d9139f563bf061c804917446547bc` |
| `app-readers/dist/index.d.ts` | `4ca17058614e3761d357ff297354e1573ea9fffbcce363a277da3320a07b2e4f` |
| `app-readers/dist/index.js` | `3d0ce034ebe129a8acec4222d15f0aeb9e0d61eafc1db1ae27eae4834d86e124` |
| `app-readers/dist/input.d.ts` | `1c868509db3045ed1b96871e3fb547db13c6e79e4f66ec05ab237abed3d5a50d` |
| `app-readers/dist/input.js` | `26904d6df49953b194414d9245f97b6d29699f8a07e01aa48a0745082f22caf1` |
| `app-readers/dist/json.d.ts` | `4b4c481e66ab3905320f05127c26f9f328718f29cc7660af9295c89b40fd58ca` |
| `app-readers/dist/json.js` | `7c6fa8399b69a60160617fff2014c2fffb25f34b42350aab30a183b47ec59c4c` |
| `app-readers/dist/losses.d.ts` | `c988d0e6805885de338e41f7e06d0b60678887ab7e48f4a6d09aa28662d055d1` |
| `app-readers/dist/losses.js` | `6a255eebf1522b34df25c12cbeb548d0188eb53faf9d9213d5194e9897546672` |
| `app-readers/dist/shared.d.ts` | `6257be3e049981bef2ff05cc2a7b1fb7cbc5fb749b9590586ef031dac5887338` |
| `app-readers/dist/shared.js` | `0cbd7b3c32f61e30b7238b4ec457bb2db580a82130782da62f69110f4b4a7fd4` |
| `app-readers/dist/worldinfo.d.ts` | `2bb5ca1c8bde45e829726ffec60a7240df42eef18140822f0357dad0b09fbc3a` |
| `app-readers/dist/worldinfo.js` | `81ecfee3d3a16148f31a03afeaa8c24c797591ca9429c71b634453e8db00b800` |
| `app-readers/package.json` | `8e0f0fc2c6457ecb95e6dcdaf87b70ea4da33c519ddd474d27b0d2b310100aae` |
