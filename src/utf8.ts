/** UTF-8 解码。安卓微信小游戏没有 TextDecoder，而 Laya 解析 .glb 时要用它读 JSON 块。 */
export function utf8Decode(input: ArrayBuffer | ArrayBufferView): string {
  const b = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  let out = "";
  let i = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0; // 去 BOM，与 TextDecoder 一致
  while (i < b.length) {
    const c = b[i++];
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c >= 0xc2 && c < 0xe0 && i < b.length) cp = ((c & 0x1f) << 6) | (b[i++] & 0x3f);
    else if (c >= 0xe0 && c < 0xf0 && i + 1 < b.length) cp = ((c & 0x0f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f);
    else if (c >= 0xf0 && c < 0xf5 && i + 2 < b.length) cp = ((c & 0x07) << 18) | ((b[i++] & 0x3f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f);
    else cp = 0xfffd;
    out += String.fromCodePoint(cp);
  }
  return out;
}

/** 运行环境没有 TextDecoder 时补一个只支持 UTF-8 的版本。 */
export function installTextDecoder(g: any): void {
  if (typeof g.TextDecoder === "function") return;
  g.TextDecoder = class {
    decode(input?: ArrayBuffer | ArrayBufferView): string {
      return input ? utf8Decode(input) : "";
    }
  };
}
