/**
 * Zero-dependency browser ZIP reader powered by native DecompressionStream('deflate-raw').
 * Parses central directory and lazily decompresses EPUB entries on demand.
 */
(function (global) {
  'use strict';

  const EOCD_SIG = 0x06054b50;
  const CD_SIG = 0x02014b50;
  const LFH_SIG = 0x04034b50;
  const utf8Decoder = new TextDecoder('utf-8');

  function normalizePath(p) {
    if (!p) return '';
    const cleaned = String(p).replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = [];
    for (const seg of cleaned.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (parts.length > 0) parts.pop();
      } else {
        parts.push(seg);
      }
    }
    return parts.join('/');
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('当前浏览器不支持 DecompressionStream，请升级 Chrome / Edge。');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const outBuf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(outBuf);
  }

  class BrowserZip {
    constructor(arrayBuffer) {
      this.bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
      this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
      this.entries = new Map();
      this.lowerIndex = new Map();
      this._cache = new Map();
      this._parseCentralDirectory();
    }

    _parseCentralDirectory() {
      const len = this.bytes.length;
      const minEocd = Math.max(0, len - 65557);
      let eocdOffset = -1;
      for (let i = len - 22; i >= minEocd; i--) {
        if (this.view.getUint32(i, true) === EOCD_SIG) {
          eocdOffset = i;
          break;
        }
      }
      if (eocdOffset < 0) {
        throw new Error('无效的 EPUB/ZIP 文件：未找到中央目录结束标记。');
      }

      const cdCount = this.view.getUint16(eocdOffset + 10, true);
      const cdOffset = this.view.getUint32(eocdOffset + 16, true);
      let ptr = cdOffset;

      for (let i = 0; i < cdCount; i++) {
        if (ptr + 46 > len || this.view.getUint32(ptr, true) !== CD_SIG) break;
        const method = this.view.getUint16(ptr + 10, true);
        const compressedSize = this.view.getUint32(ptr + 20, true);
        const uncompressedSize = this.view.getUint32(ptr + 24, true);
        const nameLen = this.view.getUint16(ptr + 28, true);
        const extraLen = this.view.getUint16(ptr + 30, true);
        const commentLen = this.view.getUint16(ptr + 32, true);
        const localOffset = this.view.getUint32(ptr + 42, true);

        const rawName = utf8Decoder.decode(this.bytes.subarray(ptr + 46, ptr + 46 + nameLen));
        const normName = normalizePath(rawName);
        if (normName && !rawName.endsWith('/')) {
          const entry = { name: normName, method, compressedSize, uncompressedSize, localOffset };
          this.entries.set(normName, entry);
          this.lowerIndex.set(normName.toLowerCase(), entry);
        }
        ptr += 46 + nameLen + extraLen + commentLen;
      }
    }

    findEntry(targetPath) {
      const norm = normalizePath(targetPath);
      if (this.entries.has(norm)) return this.entries.get(norm);
      try {
        const decoded = normalizePath(decodeURIComponent(norm));
        if (this.entries.has(decoded)) return this.entries.get(decoded);
        const low = decoded.toLowerCase();
        if (this.lowerIndex.has(low)) return this.lowerIndex.get(low);
      } catch {}
      return this.lowerIndex.get(norm.toLowerCase()) || null;
    }

    async readBytes(targetPath) {
      const entry = this.findEntry(targetPath);
      if (!entry) return null;
      if (this._cache.has(entry.name)) return this._cache.get(entry.name);

      const lo = entry.localOffset;
      if (lo + 30 > this.bytes.length || this.view.getUint32(lo, true) !== LFH_SIG) {
        throw new Error(`ZIP 文件头损坏：${entry.name}`);
      }
      const nameLen = this.view.getUint16(lo + 26, true);
      const extraLen = this.view.getUint16(lo + 28, true);
      const dataStart = lo + 30 + nameLen + extraLen;
      const slice = this.bytes.subarray(dataStart, dataStart + entry.compressedSize);

      let result;
      if (entry.method === 0) {
        result = new Uint8Array(slice);
      } else if (entry.method === 8) {
        result = await inflateRaw(slice);
      } else {
        throw new Error(`不支持的 ZIP 压缩方式 (${entry.method})：${entry.name}`);
      }
      this._cache.set(entry.name, result);
      return result;
    }

    async readText(targetPath) {
      const bytes = await this.readBytes(targetPath);
      if (!bytes) return null;
      return utf8Decoder.decode(bytes).replace(/^\uFEFF/, '');
    }
  }

  const api = { BrowserZip, normalizePath };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.EdgeLegacyBrowserZip = api;
})(typeof window !== 'undefined' ? window : globalThis);
