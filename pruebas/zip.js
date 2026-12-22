"use strict";
const zlib = require("node:zlib");
// ZIP mínimo: [nombre, contenido, { guardar, cifrado, tam }].
function zip(archivos, { prefijo = Buffer.alloc(0) } = {}) {
  const locales = [], centrales = [];
  let o = 0;
  for (const [nombre, contenido, op = {}] of archivos) {
    const n = Buffer.from(nombre, "utf8"), crudo = Buffer.from(contenido);
    const comp = op.guardar ? crudo : zlib.deflateRawSync(crudo);
    const banderas = 0x800 | (op.cifrado ? 1 : 0), metodo = op.guardar ? 0 : 8;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(banderas, 6); local.writeUInt16LE(metodo, 8);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(crudo.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(banderas, 8);
    central.writeUInt16LE(metodo, 10); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(op.tam ?? crudo.length, 24);
    central.writeUInt16LE(n.length, 28); central.writeUInt32LE(o, 42);
    locales.push(local, n, comp);
    centrales.push(central, n);
    o += 30 + n.length + comp.length;
  }
  const dir = Buffer.concat(centrales), fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(archivos.length, 8); fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(dir.length, 12); fin.writeUInt32LE(o, 16);
  return Buffer.concat([prefijo, ...locales, dir, fin]);
}
module.exports = zip;
