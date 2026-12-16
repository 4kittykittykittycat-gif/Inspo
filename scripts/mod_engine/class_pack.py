"""Lossless staging format for Webcraft's Java and Mixin class archives.

WCP2 starts with <4sII (magic, constant count, file count). Each <HIIII
directory entry contains path size, original size, tail size, token bytes,
operand bytes, then the length of the shared ASCII prefix with the previous
path (one byte included in path size) and the remaining UTF-8 path bytes.

The dictionary holds modified UTF-8 constants. Plain entries are unchanged
classfile records. Compressed entries have tag 1 + prefix length, u16 suffix
length, u8 distance to a plain dictionary entry and the suffix. Only cold
constants use this representation. References never form chains.

Three streams follow in directory order. The first contains unsigned LEB128
tokens for constant pool tags and dictionary references. The second contains
the original ten-byte class header and constant operands. A local u16 pool
index is represented by a signed delta from its slot biased by 64, or an
absolute index biased by 128 for longer distances. The last stream holds
unchanged class bodies and other files. No user archives use this format.
"""
from collections import Counter
from io import BytesIO
from struct import Struct
from zipfile import ZipFile

MAGIC = b"WCP\x02"
HEADER = Struct("<4sII")
ENTRY = Struct("<HIIII")
WIDTH = {3: 5, 4: 5, 5: 9, 6: 9, 7: 3, 8: 3, 9: 5, 10: 5, 11: 5,
         12: 5, 15: 4, 16: 3, 17: 5, 18: 5, 19: 3, 20: 3}


def constants(data):
    if len(data) < 10 or data[:4] != b"\xca\xfe\xba\xbe":
        raise ValueError("Missing class header")
    count = int.from_bytes(data[8:10], "big")
    pos, slot = 10, 1
    while slot < count:
        if pos >= len(data):
            raise ValueError("Truncated constant pool")
        tag = data[pos]
        if tag == 1:
            end = pos + 3 + int.from_bytes(data[pos+1:pos+3], "big")
        elif tag in WIDTH:
            end = pos + WIDTH[tag]
        else:
            raise ValueError("Unknown constant pool tag %d" % tag)
        if end > len(data):
            raise ValueError("Truncated constant pool entry")
        yield tag, pos, end, slot
        pos = end
        slot += 2 if tag in (5, 6) else 1
    if slot != count:
        raise ValueError("Invalid constant pool size")


def token(out, value):
    while value >= 128:
        out.append((value & 127) | 128)
        value >>= 7
    out.append(value)


def reference(out, data, pos, slot):
    index = (data[pos] << 8) | data[pos + 1]
    delta = index - slot
    if -64 <= delta < 64:
        out.append(64 + delta)
    else:
        token(out, 128 + index)


def split(data, lookup):
    ops, raw = bytearray(), bytearray(data[:10])
    end = 10
    for tag, pos, end, slot in constants(data):
        if tag == 1:
            token(ops, lookup[data[pos:end]] + 21)
            continue
        ops.append(tag)
        if 3 <= tag <= 6:
            raw.extend(data[pos+1:end])
            continue
        if tag in (9, 10, 11, 12):
            reference(raw, data, pos + 1, slot)
        elif tag in (15, 17, 18):
            # Method handle kind or bootstrap method index.
            raw.extend(data[pos+1:end-2])
        reference(raw, data, end - 2, slot)
    if len(ops) + len(raw) >= end:
        return b"", b"", data
    return ops, raw, data[end:]


def common(a, b):
    limit = min(len(a), len(b), 254)
    n = 0
    while n < limit and a[n] == b[n]:
        n += 1
    return n


def dictionary_bytes(items):
    out = bytearray()
    parent = 0
    for i, item in enumerate(items):
        if i >= 8192 and i-parent <= 255:
            prefix = common(items[parent][3:], item[3:])
            # Spend a complete record if it gives the next group a longer prefix.
            if prefix >= 6 and (i+1 == len(items) or common(item[3:], items[i+1][3:]) <= prefix + 4):
                suffix = item[prefix+3:]
                out.extend((prefix+1, len(suffix) >> 8, len(suffix) & 255, i-parent))
                out.extend(suffix)
                continue
        parent = i
        out.extend(item)
    return out


def pack(archive):
    """Convert a generated ZIP, keeping the order, path and bytes of every file."""
    with ZipFile(BytesIO(archive)) as z:
        files = z.infolist()
        if len({f.filename for f in files}) != len(files):
            raise ValueError("Duplicate class pack path")
        freq = Counter()
        for f in files:
            if f.filename.endswith(".class"):
                data = z.read(f)
                freq.update(data[p:q] for tag, p, q, _ in constants(data) if tag == 1)
        ranked = [record for record, _ in freq.most_common()]
        del freq
        dictionary = []
        # Tokens 0 through 20 are reserved for class file tags.
        for lo, hi in ((0, 107), (107, 16363), (16363, len(ranked))):
            dictionary.extend(sorted(ranked[lo:hi], key=lambda r: r[3:]))
        lookup = {record: index for index, record in enumerate(dictionary)}
        directory = bytearray(HEADER.pack(MAGIC, len(dictionary), len(files)))
        tokens, literals, tails = bytearray(), bytearray(), bytearray()
        last = b""
        for f in files:
            path = f.filename.encode("utf-8")
            data = z.read(f)
            ops, raw, tail = split(data, lookup) if path.endswith(b".class") else (b"", b"", data)
            prefix = common(last, path)
            if not path[:prefix].isascii():
                prefix = 0
            directory.extend(ENTRY.pack(1+len(path)-prefix, len(data), len(tail), len(ops), len(raw)))
            directory.append(prefix)
            directory.extend(path[prefix:])
            last = path
            tokens.extend(ops)
            literals.extend(raw)
            tails.extend(tail)
        return b"".join((directory, dictionary_bytes(dictionary), tokens, literals, tails))
