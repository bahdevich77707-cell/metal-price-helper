/* Сборка .zip для тестов: makeZip({ имя: текст | байты }, параметры) → Uint8Array.
   method: 'deflate' (по умолчанию) или 'store'; utf8: false — имена в CP866 без флага бита 11,
   как их пишет старый архиватор Windows. */
import { deflateRawSync, crc32 } from 'node:zlib';

const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

/** Кириллица и ASCII → CP866. */
function cp866(s) {
  return [...s].map((ch) => {
    const c = ch.charCodeAt(0);
    if (c < 0x80) return c;
    if (c >= 0x410 && c <= 0x43f) return c - 0x410 + 0x80; // А..п
    if (c >= 0x440 && c <= 0x44f) return c - 0x440 + 0xe0; // р..я
    if (ch === 'Ё') return 0xf0;
    if (ch === 'ё') return 0xf1;
    throw new Error('нет в CP866: ' + ch);
  });
}

export function makeZip(files, { method = 'deflate', utf8 = true } = {}) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? new TextEncoder().encode(content) : Uint8Array.from(content);
    const packed = method === 'store' ? data : new Uint8Array(deflateRawSync(data));
    const nameBytes = utf8 ? [...new TextEncoder().encode(name)] : cp866(name);
    const flags = utf8 ? 0x0800 : 0;
    const m = method === 'store' ? 0 : 8;
    const crc = crc32(data) >>> 0;
    const common = [...u16(20), ...u16(flags), ...u16(m), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(packed.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0)];
    const lh = [...u32(0x04034b50), ...common, ...nameBytes];
    central.push(...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0),
      ...u32(offset), ...nameBytes);
    local.push(...lh, ...packed);
    offset += lh.length + packed.length;
  }
  const n = Object.keys(files).length;
  const eocd = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(n), ...u16(n),
    ...u32(central.length), ...u32(offset), ...u16(0)];
  return Uint8Array.from([...local, ...central, ...eocd]);
}
