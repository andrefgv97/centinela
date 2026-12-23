"""Comprueba localmente las páginas SHA-256 de firmas ad hoc Mach-O de desarrollo.

No evalúa Gatekeeper, la notarización ni las identidades de desarrollador.
No carga ni ejecuta ningún binario. Acepta Mach-O 64 bits de Intel y ARM64.
"""
import hashlib
import pathlib
import struct
import sys

def require(cond, reason):
    if not cond:
        raise ValueError(reason)

def slices(d):
    if d[:4] == b'\xcf\xfa\xed\xfe':
        entries = [(0, 0, len(d))]
    else:
        magic, count = struct.unpack_from('>II', d)
        require(magic == 0xcafebabe and 0 < count <= 8, 'FAT')
        entries = []
        for i in range(count):
            cpu, _, off, length, align = struct.unpack_from('>5I', d, 8 + i*20)
            require(align <= 30 and off % (1 << align) == 0, 'alineación FAT')
            require(off >= 8+count*20 and off + length <= len(d), 'tamaño FAT')
            entries.append((cpu, off, length))
    for cpu, off, length in entries:
        arch = d[off:off+length]
        magic, actual, _, _, ncmds, cmdsize, *_ = struct.unpack_from('<8I', arch)
        require(magic == 0xfeedfacf and (not cpu or cpu == actual), 'cabecera Mach-O')
        name = {0x1000007:'x86_64', 0x100000c:'arm64'}[actual]
        cmds, q = [], 32
        for _ in range(ncmds):
            cmd, size = struct.unpack_from('<II', arch, q)
            require(size >= 8 and q + size <= len(arch), 'comando Mach-O')
            cmds.append((cmd, arch[q:q+size]))
            q += size
        require(q == 32 + cmdsize, 'tamaño de comandos')
        yield name, arch, cmds

def check_directory(data, limit, cd, slots):
    magic, size, version, flags, start, ident, special, pages, code_limit = struct.unpack_from('>9I',cd)
    require(magic == 0xfade0c02 and size == len(cd), 'CodeDirectory')
    require(flags & 2, 'se esperaba una firma ad hoc')
    require(0 < limit == code_limit and code_limit <= len(data), 'límite de código')
    require(version < 0x20200 or struct.unpack_from('>I', cd, 48)[0] == 0, 'Team ID en firma de desarrollo')
    hsize, htype, _, shift = struct.unpack_from('>4B', cd, 36)
    require(hsize == 32 and htype == 2 and 0 < shift <= 20, 'formato de hash')
    chunk = 1 << shift
    require(pages == (limit+chunk-1)//chunk and start + pages*hsize <= size and start >= special*hsize, 'páginas')
    for index in range(pages):
        actual = hashlib.sha256(data[index*chunk:min((index+1)*chunk, limit)]).digest()
        off = start + index*hsize
        require(actual == cd[off:off+hsize], 'no coincide la página %d' % index)
    for slot in range(1, special + 1):
        expected = cd[start-slot*hsize:start-(slot-1)*hsize]
        if slot in slots:
            require(expected == hashlib.sha256(slots[slot]).digest(), 'no coincide el recurso interno %d' % slot)
        elif slot not in (1,3):
            require(expected == bytes(hsize), 'falta el recurso interno %d' % slot)
    return cd[ident:cd.index(b'\0', ident)].decode('utf-8'), pages, flags

def inspect(path):
    d = pathlib.Path(path).read_bytes()
    for name, arch, commands in slices(d):
        [sig] = [b for cmd, b in commands if cmd==0x1d]
        begin, length = struct.unpack_from('<II', sig, 8)
        require(begin + length <= len(arch), 'posición de firma')
        magic, size, count = struct.unpack_from('>III', arch,begin)
        require(magic==0xfade0cc0 and size<=length and 12+8*count<=size,'superblob')
        slots = {}
        for k in range(count):
            slot, off=struct.unpack_from('>II',arch, begin+12+k*8)
            require(slot not in slots and off+8<=size,'posición de componente')
            n=struct.unpack_from('>I',arch, begin+off+4)[0]
            require(8<=n<=size-off,'longitud de componente')
            slots[slot]=arch[begin+off:begin+off+n]
        require(0x10000 not in slots or len(slots[0x10000]) == 8,'CMS inesperado')
        identifier, pages, flags = check_directory(arch, begin, slots[0], slots)
        print(f'{path} · {name} · {identifier} · {pages} páginas SHA-256 correctas · 0x{flags:x}')
        yield name, identifier, flags, commands

if __name__ == '__main__':
    if not sys.argv[1:]:
        sys.exit('Uso: python3 verificar_firma.py ARCHIVO_MACH_O ...')
    for p in sys.argv[1:]:
        list(inspect(p))
