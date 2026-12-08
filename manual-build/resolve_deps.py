#!/usr/bin/env python3
"""Resolve the 5 runtime deps of yiwei-ai + transitive compile deps, newest-wins.
Downloads AAR/JAR from Google Maven first, then Maven Central.
"""
import os, re, urllib.request, xml.etree.ElementTree as ET

BASE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE, "deps")
os.makedirs(OUT, exist_ok=True)

GOOGLE = "https://dl.google.com/dl/android/maven2"
CENTRAL = "https://repo.maven.apache.org/maven2"

ROOTS = [
    ("androidx.webkit", "webkit", "1.14.0"),
    ("androidx.appcompat", "appcompat", "1.7.1"),
    ("androidx.activity", "activity-ktx", "1.10.1"),
    ("com.google.android.material", "material", "1.12.0"),
    ("androidx.lifecycle", "lifecycle-process", "2.10.0"),
    # account-session plugin module
    ("androidx.core", "core-ktx", "1.15.0"),
    ("androidx.browser", "browser", "1.8.0"),  # v0.6.0 plugin uses CustomTabs (was missing -> kotlinc unresolved reference)
    ("androidx.webkit", "webkit", "1.18.0"),
    ("com.journeyapps", "zxing-android-embedded", "4.3.0"),
    # tauri-android api module
    ("com.fasterxml.jackson.core", "jackson-databind", "2.15.3"),
    ("com.fasterxml.jackson.datatype", "jackson-datatype-json-org", "2.15.3"),
]

NS = {"m": "http://maven.apache.org/POM/4.0.0"}
_pom_cache = {}

def fetch(url):
    # urllib hits IncompleteRead on repo.maven.apache.org through the egress proxy;
    # curl handles the same URLs fine, so shell out to it.
    import subprocess
    r = subprocess.run(
        ["curl", "-fsSL", "--retry", "3", "--retry-all-errors", "-A",
         "yiwei-ai-manual-build/1.0", url],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120)
    if r.returncode != 0:
        raise IOError(f"curl {r.returncode}: {url}: {r.stderr.decode(errors='replace')[:200]}")
    return r.stdout

def ver_key(v):
    parts = []
    for p in re.split(r"[.\-]", v):
        parts.append((0, int(p)) if p.isdigit() else (1, p))
    return parts

def artifact_url(base, group, art, ver, ext):
    return base + "/" + group.replace(".", "/") + "/" + art + "/" + ver + f"/{art}-{ver}.{ext}"

def try_download(group, art, ver):
    for base in (GOOGLE, CENTRAL):
        for ext in ("aar", "jar"):
            try:
                data = fetch(artifact_url(base, group, art, ver, ext))
            except Exception:
                continue
            fn = os.path.join(OUT, f"{group}.{art}-{ver}.{ext}")
            with open(fn, "wb") as f:
                f.write(data)
            print(f"OK {group}:{art}:{ver} ({ext}, {len(data)}B)", flush=True)
            return fn
    print(f"MISS {group}:{art}:{ver}", flush=True)
    return None

def fetch_pom(group, art, ver):
    if (group, art, ver) in _pom_cache:
        return _pom_cache[(group, art, ver)]
    data = None
    for base in (GOOGLE, CENTRAL):
        try:
            data = fetch(artifact_url(base, group, art, ver, "pom"))
            break
        except Exception:
            continue
    _pom_cache[(group, art, ver)] = data
    return data

def collect_props(tree):
    props = {}
    for elname in ("m:properties",):
        el = tree.find(elname, NS)
        if el is not None:
            for c in el:
                props[c.tag.split("}")[-1]] = c.text or ""
    parent = tree.find("m:parent", NS)
    if parent is not None:
        pg = parent.findtext("m:groupId", namespaces=NS)
        pa = parent.findtext("m:artifactId", namespaces=NS)
        pv = parent.findtext("m:version", namespaces=NS)
        if pg and pa and pv:
            ppom = fetch_pom(pg, pa, pv)
            if ppom:
                try:
                    ptree = ET.fromstring(ppom)
                    pp = ptree.find("m:properties", NS)
                    if pp is not None:
                        for c in pp:
                            props.setdefault(c.tag.split("}")[-1], c.text or "")
                except Exception:
                    pass
    for _ in range(5):
        changed = False
        for k, v in list(props.items()):
            for pk, pv in props.items():
                if "${" + pk + "}" in v:
                    props[k] = v.replace("${" + pk + "}", pv)
                    changed = True
        if not changed:
            break
    return props

def get_compile_deps(group, art, ver):
    pom = fetch_pom(group, art, ver)
    if pom is None:
        print(f"NO POM {group}:{art}:{ver}", flush=True)
        return []
    try:
        tree = ET.fromstring(pom)
    except Exception as e:
        print(f"BAD POM {group}:{art}:{ver}: {e}", flush=True)
        return []
    props = collect_props(tree)
    props.setdefault("project.version", ver)
    def sub(s):
        if s is None:
            return None
        for _ in range(5):
            new = s
            for k, v in props.items():
                new = new.replace("${" + k + "}", v)
            if new == s:
                break
            s = new
        return s
    out = []
    deps_el = tree.find("m:dependencies", NS)
    if deps_el is None:
        return out
    for d in deps_el.findall("m:dependency", NS):
        scope = d.findtext("m:scope", namespaces=NS) or "compile"
        optional = d.findtext("m:optional", namespaces=NS) == "true"
        # Maven POM 里 Gradle 发布的库常用 api/implementation 作用域
        # （标准 Maven 只有 compile/runtime）。api == compile，缺了它会丢依赖：
        # zxing-android-embedded 4.3.0 的 com.google.zxing:core:3.4.1 就是 api，
        # 之前被跳过，dex 里就没有 BarcodeFormat/MultiFormatReader，扫码即崩。
        if scope in ("api", "implementation"):
            scope = "compile"
        if scope not in ("compile", "runtime", "") or optional:
            continue
        dg = sub(d.findtext("m:groupId", namespaces=NS))
        da = sub(d.findtext("m:artifactId", namespaces=NS))
        dv = sub(d.findtext("m:version", namespaces=NS))
        if not dg or not da or not dv or "${" in dv:
            continue
        if dv.startswith("[") or dv.startswith("("):
            # version range: take the lower bound (exact "[x]" -> x)
            m = re.search(r"[\d]+(?:\.[\d]+)*", dv)
            if not m:
                continue
            dv = m.group(0)
        out.append((dg, da, dv))
    return out

def main():
    best = {}       # (g,a) -> version (highest seen)
    expanded = set()
    downloaded = []
    queue = list(ROOTS)
    for g, a, v in ROOTS:
        best[(g, a)] = v
    while queue:
        g, a, v = queue.pop(0)
        if best.get((g, a)) != v:
            continue  # superseded by a newer version
        key = (g, a, v)
        if key in expanded:
            continue
        expanded.add(key)
        fn = try_download(g, a, v)
        if fn:
            downloaded.append(fn)
        for dg, da, dv in get_compile_deps(g, a, v):
            cur = best.get((dg, da))
            if cur is None or ver_key(dv) > ver_key(cur):
                best[(dg, da)] = dv
                queue.append((dg, da, dv))
    print(f"\nDownloaded {len(downloaded)} artifacts, {len(best)} unique coords", flush=True)
    with open(os.path.join(BASE, "deps.txt"), "w") as f:
        for fn in sorted(downloaded):
            f.write(fn + "\n")

if __name__ == "__main__":
    main()
