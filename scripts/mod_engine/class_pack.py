"""Lossless staging format for Webcraft's Java and Mixin class archives.

WCP1 holds a directory, a dictionary of unchanged CONSTANT_Utf8 records,
then three streams in directory order. Tokens select either references
to dictionary records or runs of literal bytes. Store the bytes after the
last reference separately. Grouping similar bytes improves gzip compression.
The translator can read one entry without expanding any other entry.

The header is <4sII (magic, dictionary count, file count). Each directory
record is <HIIII (UTF-8 path length, original size, tail size, token bytes,
literal bytes) followed by the path. Entries without tokens are stored in
the tail stream verbatim. The dictionary includes each record's tag and
big-endian class file length. User JARs never use this format.
"""
from collections import Counter
from io import BytesIO
from struct import Struct
from zipfile import ZipFile

MAGIC = b"WCP\x01"
HEADER = Struct("<4sII")
ENTRY = Struct("<HIIII")
WIDTH = {3: 5, 4: 5, 5: 9, 6: 9, 7: 3, 8: 3, 9: 5, 10: 5, 11: 5,
         12: 5, 15: 4, 16: 3, 17: 5, 18: 5, 19: 3, 20: 3}


def strings(data):
    """Yield offsets and original bytes, including modified UTF-8 and NUL."""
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
            if end > len(data):
                raise ValueError("Truncated UTF-8 record")
            yield pos, data[pos:end]
            pos = end
        else:
            if tag not in WIDTH:
                raise ValueError("Unknown constant pool tag %d" % tag)
            pos += WIDTH[tag]
            if tag in (5, 6):
                slot += 1
        slot += 1
    if slot != count or pos > len(data):
        raise ValueError("Invalid constant pool size")


def token(out, value):
    """Unsigned LEB128. The low bit distinguishes references from lengths."""
    while value >= 128:
        out.append((value & 127) | 128)
        value >>= 7
    out.append(value)


def split(data, lookup):
    ops, literals = bytearray(), bytearray()
    start = 0
    for offset, record in strings(data):
        if offset > start:
            token(ops, (offset - start) * 2)
            literals.extend(data[start:offset])
        token(ops, lookup[record] * 2 + 1)
        start = offset + len(record)
    if len(ops) + len(literals) >= start:
        return b"", b"", data
    return ops, literals, data[start:]


def pack(archive):
    """Convert a generated ZIP, keeping the order, path and bytes of every file."""
    with ZipFile(BytesIO(archive)) as z:
        files = z.infolist()
        if len({f.filename for f in files}) != len(files):
            raise ValueError("Duplicate class pack path")
        freq = Counter()
        for f in files:
            if f.filename.endswith(".class"):
                freq.update(record for _, record in strings(z.read(f)))
        # Use the shortest tokens for the most common constants. Within each
        # token width, sort by payload so gzip can reuse package prefixes.
        ranked = [record for record, _ in freq.most_common()]
        del freq
        dictionary = []
        for lo, hi in ((0, 64), (64, 8192), (8192, len(ranked))):
            dictionary.extend(sorted(ranked[lo:hi], key=lambda r: r[3:]))
        lookup = {record: index for index, record in enumerate(dictionary)}
        directory = bytearray(HEADER.pack(MAGIC, len(dictionary), len(files)))
        tokens, literals, tails = bytearray(), bytearray(), bytearray()
        for f in files:
            path = f.filename.encode("utf-8")
            data = z.read(f)
            ops, raw, tail = split(data, lookup) if path.endswith(b".class") else (b"", b"", data)
            directory.extend(ENTRY.pack(len(path), len(data), len(tail), len(ops), len(raw)))
            directory.extend(path)
            tokens.extend(ops)
            literals.extend(raw)
            tails.extend(tail)
        return b"".join((directory, b"".join(dictionary), tokens, literals, tails))
