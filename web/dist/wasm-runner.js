'use strict';

const MAX_MODULE_BYTES = 1024 * 1024;
const MAX_MEMORY_PAGES = 256; // 256 × 64 KiB = 16 MiB hard module-declared ceiling.
const MAX_TABLE_ELEMENTS = 4096;

function readU32Leb(bytes, cursor) {
  let value = 0;
  let shift = 0;
  let offset = cursor;
  while (offset < bytes.length && shift <= 28) {
    const byte = bytes[offset++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: value >>> 0, next: offset };
    shift += 7;
  }
  throw new Error('Malformed WebAssembly section length.');
}

function validateResourceLimits(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d ||
      bytes[4] !== 0x01 || bytes[5] !== 0x00 || bytes[6] !== 0x00 || bytes[7] !== 0x00) {
    throw new Error('Only standard WebAssembly 1.0 modules are accepted.');
  }

  let cursor = 8;
  while (cursor < bytes.length) {
    const sectionId = bytes[cursor++];
    const size = readU32Leb(bytes, cursor);
    cursor = size.next;
    const sectionEnd = cursor + size.value;
    if (sectionEnd > bytes.length) throw new Error('Malformed WebAssembly section.');

    if (sectionId === 2) {
      const imports = readU32Leb(bytes, cursor);
      if (imports.value !== 0) throw new Error('Modules requiring host imports are not supported.');
    }

    if (sectionId === 5) {
      const count = readU32Leb(bytes, cursor);
      if (count.value > 1) throw new Error('At most one linear memory is permitted.');
      let offset = count.next;
      for (let index = 0; index < count.value; index += 1) {
        const flags = readU32Leb(bytes, offset);
        offset = flags.next;
        // Require an explicit maximum; reject shared and memory64 memory types.
        if (flags.value !== 1) throw new Error('Linear memory must declare a non-shared 32-bit maximum.');
        const minimum = readU32Leb(bytes, offset);
        const maximum = readU32Leb(bytes, minimum.next);
        offset = maximum.next;
        if (minimum.value > MAX_MEMORY_PAGES || maximum.value > MAX_MEMORY_PAGES || minimum.value > maximum.value) {
          throw new Error('Module linear memory exceeds the 16 MiB safety limit.');
        }
      }
    }

    if (sectionId === 4) {
      const count = readU32Leb(bytes, cursor);
      if (count.value > 1) throw new Error('At most one table is permitted.');
      let offset = count.next;
      for (let index = 0; index < count.value; index += 1) {
        const elementType = bytes[offset++];
        if (elementType !== 0x70) throw new Error('Only function-reference tables are supported.');
        const flags = readU32Leb(bytes, offset);
        offset = flags.next;
        if (flags.value !== 1) throw new Error('Tables must declare a maximum.');
        const minimum = readU32Leb(bytes, offset);
        const maximum = readU32Leb(bytes, minimum.next);
        offset = maximum.next;
        if (minimum.value > MAX_TABLE_ELEMENTS || maximum.value > MAX_TABLE_ELEMENTS || minimum.value > maximum.value) {
          throw new Error('Module table exceeds the safety limit.');
        }
      }
    }

    cursor = sectionEnd;
  }
}

self.onmessage = async (event) => {
  try {
    const { operation, bytes, exportName, args } = event.data || {};
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength === 0 || bytes.byteLength > MAX_MODULE_BYTES) {
      throw new Error('Invalid or oversized WebAssembly module.');
    }

    validateResourceLimits(bytes);
    const module = await WebAssembly.compile(bytes);
    if (WebAssembly.Module.imports(module).length) throw new Error('Modules requiring host imports are not supported.');
    const exports = WebAssembly.Module.exports(module)
      .filter((item) => item.kind === 'function')
      .map((item) => item.name);

    if (operation === 'inspect') {
      self.postMessage({ ok: true, exports });
      return;
    }
    if (operation !== 'call') throw new Error('Unsupported operation.');
    if (typeof exportName !== 'string' || !exports.includes(exportName)) {
      throw new Error('Requested function is not an exported function.');
    }
    if (!Array.isArray(args) || args.length > 16 || args.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
      throw new Error('Arguments must be at most 16 finite numbers.');
    }

    const instance = await WebAssembly.instantiate(module, {});
    const fn = instance.exports[exportName];
    if (typeof fn !== 'function') throw new Error('The selected export is not callable.');
    const result = fn(...args);
    self.postMessage({ ok: true, result: typeof result === 'bigint' ? result.toString() : result });
  } catch (error) {
    self.postMessage({ ok: false, error: error?.message || 'WebAssembly operation failed.' });
  }
};
