"""Build a compact gzipped 1.21.x Intermediary -> Mojmap 26.3 mapping pack for mod compatibility."""
from __future__ import annotations

import argparse
import gzip
import io
import json
import os
import re
import urllib.request
import zipfile
from pathlib import Path

VERSIONS = ("1.21.1", "1.21.4", "1.21.8", "1.21.11")
PRIMS = {
    "void": "V",
    "boolean": "Z",
    "byte": "B",
    "char": "C",
    "short": "S",
    "int": "I",
    "long": "J",
    "float": "F",
    "double": "D",
}
RENAME_263 = {
    "net/minecraft/resources/ResourceLocation": "net/minecraft/resources/Identifier",
    "net/minecraft/client/gui/GuiGraphics": "net/minecraft/client/gui/GuiGraphicsExtractor",
}
BLAZE3D_TO_RENDERPEARL_RE = re.compile(
    r"^com/mojang/blaze3d/(?:"
    r"pipeline/(RenderPipeline(?:\$(?:Builder|Snippet))?|CompiledRenderPipeline(?:\$Pending)?|"
    r"ShaderSource(?:\$CachedIncludeSource)?|BlendEquation|BlendFactor|BlendFunction|BlendOp|"
    r"ColorTargetState(?:\$WriteMask)?|CompareOp|DepthStencilState|IndexType|PolygonMode|"
    r"PrimitiveTopology|ShaderType|UniformType|BindGroupLayout(?:\$(?:Builder|UniformDescription))?)"
    r"|textures/(AddressMode|FilterMode|GpuSampler|GpuTexture(?:\$Usage)?|GpuTextureView|TextureFormat|GpuFormat)"
    r"|buffers/(GpuBuffer(?:\$Usage)?|GpuBufferSlice(?:\$MappedView)?|TransientMemory)"
    r"|vertex/(VertexFormat(?:\$Builder)?|VertexFormatElement)"
    r"|systems/(RenderPass(?:\$(?:Draw|RenderArea|UniformUploader))?|CommandEncoder|GpuFence|GpuQuery|GpuQueryPool|GpuDevice)"
    r")$"
)


def _remap_263_class(name: str) -> str:
    if name in RENAME_263:
        return RENAME_263[name]
    m = BLAZE3D_TO_RENDERPEARL_RE.match(name)
    if not m:
        return name
    p, t, b, v, s = m.groups()
    base = "com/mojang/renderpearl/api/"
    if p:
        return base + "pipeline/" + p
    if t:
        return base + ("GpuFormat" if t in ("TextureFormat", "GpuFormat") else "textures/" + t)
    if b:
        return base + "buffers/" + b
    if v:
        return base + "vertex/" + v
    if s:
        return base + ("device/GpuDevice" if s == "GpuDevice" else "commands/" + s)
    return name


def build_pack_bytes(versions: tuple[str, ...] = VERSIONS, timeout: int = 25) -> bytes:
    manifest = json.loads(
        urllib.request.urlopen(
            "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json",
            timeout=timeout,
        ).read()
    )
    by_id = {v["id"]: v["url"] for v in manifest["versions"]}

    cls_map: dict[str, str] = {}
    meth_map: dict[int, str] = {}
    fld_map: dict[int, str] = {}

    for ver in versions:
        if ver not in by_id:
            continue
        vmeta = json.loads(urllib.request.urlopen(by_id[ver], timeout=timeout).read())
        pg_text = urllib.request.urlopen(
            vmeta["downloads"]["client_mappings"]["url"], timeout=timeout
        ).read().decode("utf-8")
        pg_lines = pg_text.splitlines()
        obf_to_moj_cls: dict[str, str] = {}
        moj_to_obf_cls: dict[str, str] = {}
        for line in pg_lines:
            if not line or line.startswith("#") or line.startswith(" "):
                continue
            left, right = line.split(" -> ")
            moj = left.strip().replace(".", "/")
            obf = right.rstrip(":").strip().replace(".", "/")
            obf_to_moj_cls[obf] = moj
            moj_to_obf_cls[moj] = obf

        def type_to_obf_desc(t: str) -> str:
            arr = ""
            while t.endswith("[]"):
                arr += "["
                t = t[:-2]
            if t in PRIMS:
                return arr + PRIMS[t]
            moj = t.replace(".", "/")
            return arr + "L" + moj_to_obf_cls.get(moj, moj) + ";"

        obf_to_moj_fld: dict[tuple[str, str], str] = {}
        obf_to_moj_mth: dict[tuple[str, str, str], str] = {}
        cur_obf = None
        for line in pg_lines:
            if not line or line.startswith("#"):
                continue
            if not line.startswith(" "):
                cur_obf = line.split(" -> ")[1].rstrip(":").strip().replace(".", "/")
            else:
                s = line.strip()
                left, obf_name = s.split(" -> ")
                if "(" in left:
                    if ":" in left.split(" ")[0]:
                        left = left.split(":", 2)[2]
                    ret_t, rest = left.split(" ", 1)
                    mname, args_s = rest.split("(", 1)
                    args_desc = "".join(type_to_obf_desc(a) for a in args_s[:-1].split(",") if a)
                    obf_to_moj_mth[(cur_obf, obf_name, "(" + args_desc + ")" + type_to_obf_desc(ret_t))] = mname
                else:
                    _, fname = left.split(" ", 1)
                    obf_to_moj_fld[(cur_obf, obf_name)] = fname

        inter_url = f"https://maven.fabricmc.net/net/fabricmc/intermediary/{ver}/intermediary-{ver}-v2.jar"
        zbytes = urllib.request.urlopen(inter_url, timeout=timeout).read()
        tiny = zipfile.ZipFile(io.BytesIO(zbytes)).read("mappings/mappings.tiny").decode("utf-8")
        cur_c_obf = None
        for line in tiny.splitlines():
            if line.startswith("c\t"):
                parts = line.split("\t")
                cur_c_obf = parts[1]
                inter_c = parts[2]
                moj_c = obf_to_moj_cls.get(cur_c_obf)
                if moj_c:
                    key = inter_c[14:] if inter_c.startswith("net/minecraft/") else inter_c
                    cls_map[key] = _remap_263_class(moj_c)
            elif line.startswith("\tm\t"):
                parts = line.split("\t")
                obf_desc, obf_m, inter_m = parts[2], parts[3], parts[4]
                if inter_m.startswith("method_"):
                    moj_m = obf_to_moj_mth.get((cur_c_obf, obf_m, obf_desc))
                    if moj_m:
                        meth_map[int(inter_m[7:])] = moj_m
            elif line.startswith("\tf\t"):
                parts = line.split("\t")
                obf_f, inter_f = parts[3], parts[4]
                if inter_f.startswith("field_"):
                    moj_f = obf_to_moj_fld.get((cur_c_obf, obf_f))
                    if moj_f:
                        fld_map[int(inter_f[6:])] = moj_f

    lines = ["C"]
    for k in sorted(cls_map):
        v = cls_map[k]
        if v.startswith("net/minecraft/"):
            v = "~" + v[14:]
        elif v.startswith("com/mojang/"):
            v = "^" + v[11:]
        lines.append(f"{k}\t{v}")
    lines.append("M")
    for k in sorted(meth_map):
        lines.append(f"{k}\t{meth_map[k]}")
    lines.append("F")
    for k in sorted(fld_map):
        lines.append(f"{k}\t{fld_map[k]}")
    raw = ("\n".join(lines) + "\n").encode("utf-8")
    return gzip.compress(raw, compresslevel=9, mtime=0)


def ensure_pack(out_path: Path, cache_path: Path | None = None) -> Path | None:
    if cache_path and cache_path.is_file() and cache_path.stat().st_size > 10000:
        data = cache_path.read_bytes()
    else:
        data = build_pack_bytes()
        if cache_path:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = cache_path.with_suffix(".tmp")
            tmp.write_bytes(data)
            os.replace(tmp, cache_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_out = out_path.with_suffix(".tmp")
    tmp_out.write_bytes(data)
    os.replace(tmp_out, out_path)
    return out_path


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--cache", type=Path, default=None)
    args = ap.parse_args()
    p = ensure_pack(args.out, args.cache)
    print(f"wrote {p} ({p.stat().st_size / 1024:.1f} KB gzipped)")


if __name__ == "__main__":
    main()
