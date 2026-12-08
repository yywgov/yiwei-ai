#!/usr/bin/env python3
"""Manual APK build for yiwei-ai v0.1.0 (no Gradle: the sandbox blocks Java loopback TCP,
which the Gradle daemon needs). Uses aapt2 + kotlinc + d8 + zipalign + apksigner directly.
"""
import os, re, shutil, subprocess, sys, zipfile
import xml.etree.ElementTree as ET

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MB = os.path.join(APP, "manual-build")
SDK = os.path.expanduser("~/Android/Sdk")
BT = os.path.join(SDK, "build-tools", "36.0.0")
ANDROID_JAR = os.path.join(SDK, "platforms", "android-36", "android.jar")
AAPT2 = os.path.join(BT, "aapt2")
D8_JAR = os.path.join(BT, "lib", "d8.jar")
ZIPALIGN = os.path.join(BT, "zipalign")
APKSIGNER = os.path.join(BT, "apksigner")
KOTLINC = os.path.join(MB, "kotlinc", "bin", "kotlinc")
# JDK: prefer the durable workspace copy (survives VM replacement; the
# /usr/lib/jvm install vanished after a VM rebuild on 2026-11-28). Env
# YIWEI_JDK17 overrides. kotlinc/apksigner need `java` on PATH too, so the
# JDK bin dir is prepended to PATH below.
_JDK_CANDIDATES = [
    os.environ.get("YIWEI_JDK17", ""),
    os.path.expanduser("~/workspace/tools/android-build/jdk17"),
    "/usr/lib/jvm/java-17-openjdk-amd64",
]
_JDK = next((p for p in _JDK_CANDIDATES if p and os.path.isfile(os.path.join(p, "bin", "java"))), None)
if _JDK is None:
    raise SystemExit("no JDK 17 found (tried ~/workspace/tools/android-build/jdk17, /usr/lib/jvm/java-17-openjdk-amd64)")
os.environ["PATH"] = os.path.join(_JDK, "bin") + os.pathsep + os.environ.get("PATH", "")
JAVA = os.path.join(_JDK, "bin", "java")
JAVAC = os.path.join(_JDK, "bin", "javac")
KEYTOOL = os.path.join(_JDK, "bin", "keytool")

GEN = os.path.join(APP, "src-tauri", "gen", "android")
PLUGIN = os.path.join(APP, "src-tauri", "plugins", "account-session", "android")
TAURI_API = "/home/hatch/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tauri-2.12.6/mobile/android"

def _cargo_registry_dir(prefix):
    """Locate a cargo registry package dir (e.g. tauri-plugin-notification-2.8.1)
    without hardcoding the registry hash or version; highest version wins."""
    import glob as _glob
    hits = sorted(_glob.glob(os.path.expanduser(
        os.path.join("~/.cargo/registry/src/*", prefix + "*"))))
    if not hits:
        raise SystemExit(f"cargo registry package not found: {prefix}*")
    return hits[-1]

# tauri-plugin-notification (added by upstream v0.6.0, registered in
# src-tauri/src/lib.rs): its Android Kotlin sources + res + manifest live in
# the cargo registry, not in the fork tree, so the manual build must pull
# them in explicitly -- otherwise the app dies at startup in
# WryActivity.getAppClass with ClassNotFoundException
# (app.tauri.notification.NotificationPlugin), exactly what build15 hit
# in the container on 2026-12-08.
NOTIF = os.path.join(_cargo_registry_dir("tauri-plugin-notification-"),
                     "android")

OUT = os.path.join(MB, "out")
APP_ID = "me.yiwei.ai"
VERSION_CODE = 1000
VERSION_NAME = "0.1.0"

ANDROID_NS = "http://schemas.android.com/apk/res/android"
TOOLS_NS = "http://schemas.android.com/tools"
ET.register_namespace("android", ANDROID_NS)
ET.register_namespace("tools", TOOLS_NS)

def run(cmd, **kw):
    print("+", " ".join(str(c) for c in cmd), flush=True)
    r = subprocess.run(cmd, **kw)
    if r.returncode != 0:
        raise SystemExit(f"FAILED ({r.returncode}): {cmd[0]}")
    return r

def akey(el):
    return (el.tag, el.get(f"{{{ANDROID_NS}}}name", ""))

def merge_manifests():
    """Merge app manifest + plugin manifest + AAR manifests (application children,
    permissions, features). Returns path to merged manifest."""
    app_path = os.path.join(GEN, "app", "src", "main", "AndroidManifest.xml")
    tree = ET.parse(app_path)
    root = tree.getroot()
    # AGP-era manifests omit package= (namespace comes from build.gradle); aapt2 needs it
    root.set("package", APP_ID)
    app_el = root.find("application")
    # debug: cleartext on, keep other app attrs
    app_el.set(f"{{{ANDROID_NS}}}usesCleartextTraffic", "true")
    # crash fix (2026-11-28): force native-lib extraction so libyiwei_ai_lib.so
    # is always unpacked at install time, even on ROMs that default otherwise.
    app_el.set(f"{{{ANDROID_NS}}}extractNativeLibs", "true")

    def add_unique(parent, el):
        for ex in parent:
            if akey(ex) == akey(el):
                # Same element declared in several library manifests (e.g.
                # androidx.startup.InitializationProvider, tools:node="merge"):
                # AGP merges their children (the per-library meta-data
                # initializers). Dropping the later declarations loses
                # initializers -- build14 first crashed at startup on the
                # missing ProcessLifecycleInitializer meta-data, because
                # only emoji2's EmojiCompatInitializer survived the merge.
                for sub in el:
                    for attr in list(sub.attrib):
                        if attr.startswith(f"{{{TOOLS_NS}}}"):
                            del sub.attrib[attr]
                    add_unique(ex, sub)
                return
        parent.append(el)

    def merge_other(path):
        t = ET.parse(path)
        r = t.getroot()
        for child in r:
            if child.tag == "application":
                for attr, val in child.attrib.items():
                    if attr.startswith(f"{{{ANDROID_NS}}}"):
                        if attr not in app_el.attrib:
                            app_el.set(attr, val)
                for sub in child:
                    # drop tools: attrs
                    for attr in list(sub.attrib):
                        if attr.startswith(f"{{{TOOLS_NS}}}"):
                            del sub.attrib[attr]
                    add_unique(app_el, sub)
            elif child.tag in ("uses-permission", "uses-permission-sdk-23",
                               "uses-feature", "permission", "queries"):
                add_unique(root, child)
            # uses-sdk ignored: controlled by aapt2 flags

    # plugin manifest (has its own activities + networkSecurityConfig + permissions)
    merge_other(os.path.join(PLUGIN, "src", "main", "AndroidManifest.xml"))
    # tauri-plugin-notification manifest (v0.6.0): 3 receivers
    # (TimedNotificationPublisher, NotificationDismissReceiver,
    # LocalNotificationRestoreReceiver) + RECEIVE_BOOT_COMPLETED /
    # WAKE_LOCK / POST_NOTIFICATIONS permissions. Without these the plugin
    # class still loads, but scheduled/restored notifications never fire.
    merge_other(os.path.join(NOTIF, "src", "main", "AndroidManifest.xml"))
    # AAR manifests
    for d in sorted(os.listdir(os.path.join(MB, "aar"))):
        mp = os.path.join(MB, "aar", d, "AndroidManifest.xml")
        if os.path.isfile(mp):
            merge_other(mp)

    xml = ET.tostring(root, encoding="unicode")
    xml = xml.replace("${applicationId}", APP_ID)
    xml = xml.replace("${usesCleartextTraffic}", "true")
    out = os.path.join(OUT, "merged", "AndroidManifest.xml")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n' + xml)
    # Guard: every androidx.startup initializer declared by a library must
    # survive the merge, or the app dies in InitializationProvider.onCreate.
    have = set()
    for app_el2 in root.iter("application"):
        for ch in app_el2:
            if ch.tag == "provider" and ch.get(f"{{{ANDROID_NS}}}name") == \
                    "androidx.startup.InitializationProvider":
                for sub in ch:
                    if sub.tag == "meta-data":
                        have.add(sub.get(f"{{{ANDROID_NS}}}name"))
    need = {"androidx.emoji2.text.EmojiCompatInitializer",
            "androidx.lifecycle.ProcessLifecycleInitializer",
            "androidx.profileinstaller.ProfileInstallerInitializer"}
    if not need <= have:
        raise SystemExit(
            "merged manifest lost startup initializers: missing "
            + ", ".join(sorted(need - have)))
    return out

def _ver_key(v):
    parts = []
    for seg in re.split(r"[.\-]", v):
        parts.append(int(seg) if seg.isdigit() else seg)
    return tuple(parts)

def _dedupe_deps():
    """Gradle keeps only the highest version of each artifact; do the same."""
    best = {}
    for fn in os.listdir(os.path.join(MB, "deps")):
        if not (fn.endswith(".aar") or fn.endswith(".jar")):
            continue
        stem = fn[:-4] if fn.endswith(".aar") else fn[:-4]
        base, _, ver = stem.rpartition("-")
        if not base or not ver:
            continue
        if base not in best or _ver_key(ver) > _ver_key(best[base][0]):
            best[base] = (ver, fn)
    kept = {fn for _, fn in best.values()}
    dropped = [fn for fn in os.listdir(os.path.join(MB, "deps"))
               if (fn.endswith(".aar") or fn.endswith(".jar")) and fn not in kept]
    return kept, dropped

def extract_aars():
    """Unpack AARs: classes.jar -> libs, res/ -> aar-res/<name>, manifest -> aar/<name>."""
    libs = os.path.join(MB, "libs")
    os.makedirs(libs, exist_ok=True)
    # clear old jars (resolver may have changed versions)
    for f in os.listdir(libs):
        os.remove(os.path.join(libs, f))
    kept, dropped = _dedupe_deps()
    if dropped:
        print("dropped duplicate older versions:", sorted(dropped), flush=True)
    pkgs = []
    for fn in sorted(os.listdir(os.path.join(MB, "deps"))):
        if fn not in kept:
            continue
        if not fn.endswith(".aar"):
            continue
        name = fn[:-4]
        zpath = os.path.join(MB, "deps", fn)
        with zipfile.ZipFile(zpath) as z:
            names = z.namelist()
            if "classes.jar" in names:
                z.extract("classes.jar", os.path.join(MB, "tmp-aar", name))
                shutil.move(os.path.join(MB, "tmp-aar", name, "classes.jar"),
                            os.path.join(libs, name + ".jar"))
            # AAR 内嵌的 libs/*.jar 也必须解出来，否则类会丢：
            # androidx.emoji2:emoji2 1.3.0 把 flatbuffer 生成类
            # （androidx/emoji2/text/flatbuffer/MetadataList 等 49 个类）
            # 放在 libs/repackaged.jar 里，不解出来 dex 里就没有它们，
            # EmojiCompat 读字体元数据时 NoClassDefFoundError。
            for inner in sorted(n for n in names if n.startswith("libs/") and n.endswith(".jar")):
                inner_name = os.path.basename(inner)[:-4]
                z.extract(inner, os.path.join(MB, "tmp-aar", name))
                shutil.move(os.path.join(MB, "tmp-aar", name, inner),
                            os.path.join(libs, name + "-" + inner_name + ".jar"))
                print(f"extracted embedded {inner} from {fn}", flush=True)
            resdir = os.path.join(MB, "aar-res", name)
            if any(n.startswith("res/") for n in names):
                z.extractall(os.path.join(MB, "tmp-aar", name))
                shutil.copytree(os.path.join(MB, "tmp-aar", name, "res"), resdir,
                                dirs_exist_ok=True)
            if "AndroidManifest.xml" in names:
                z.extract("AndroidManifest.xml", os.path.join(MB, "aar", name))
    # plain jars
    for fn in sorted(os.listdir(os.path.join(MB, "deps"))):
        if fn.endswith(".jar") and fn in kept:
            shutil.copy(os.path.join(MB, "deps", fn), os.path.join(libs, fn))
    shutil.rmtree(os.path.join(MB, "tmp-aar"), ignore_errors=True)
    # library package names for --extra-packages
    for d in sorted(os.listdir(os.path.join(MB, "aar"))):
        mp = os.path.join(MB, "aar", d, "AndroidManifest.xml")
        if os.path.isfile(mp):
            try:
                pkgs.append(ET.parse(mp).getroot().get("package"))
            except Exception:
                pass
    return [p for p in pkgs if p]

def compile_resources(manifest_path, extra_pkgs):
    compiled = os.path.join(OUT, "compiled")
    os.makedirs(compiled, exist_ok=True)
    flats = []
    res_sources = []
    # app res
    res_sources.append(("app", os.path.join(GEN, "app", "src", "main", "res")))
    # plugin res: network security config is now canonically named
    # yiwei_network_security_config.xml at the source (renamed 2026-11-28;
    # the old maam_* copy workaround is deleted). Fail loudly if it goes missing.
    plugin_res = os.path.join(MB, "plugin-res")
    shutil.rmtree(plugin_res, ignore_errors=True)
    shutil.copytree(os.path.join(PLUGIN, "src", "main", "res"), plugin_res)
    xml_dir = os.path.join(plugin_res, "xml")
    assert os.path.isfile(os.path.join(xml_dir, "yiwei_network_security_config.xml")), \
        "missing yiwei_network_security_config.xml in plugin res"
    assert not any(f.startswith("maam_") for f in os.listdir(xml_dir)), \
        "stale maam_* network config still present"
    res_sources.append(("plugin", plugin_res))
    # tauri-plugin-notification res (v0.6.0): drawable/ic_transparent.xml.
    # Its Kotlin code references R.drawable.ic_transparent, so the package
    # must be in --extra-packages for aapt2 to emit app.tauri.notification/R.java.
    notif_res = os.path.join(NOTIF, "src", "main", "res")
    res_sources.append(("notification", notif_res))
    extra_pkgs = list(extra_pkgs) + ["app.tauri.notification"]
    # AAR res dirs
    for name in sorted(os.listdir(os.path.join(MB, "aar-res"))):
        res_sources.append((name, os.path.join(MB, "aar-res", name)))
    for name, resdir in res_sources:
        if not os.path.isdir(resdir):
            continue
        out_zip = os.path.join(compiled, name + ".zip")
        run([AAPT2, "compile", "--dir", resdir, "-o", out_zip])
        flats.append(out_zip)
    # link
    gen_r = os.path.join(OUT, "gen-r")
    os.makedirs(gen_r, exist_ok=True)
    linked_apk = os.path.join(OUT, "linked.apk")
    cmd = [AAPT2, "link", "-o", linked_apk,
           "-I", ANDROID_JAR,
           "--manifest", manifest_path,
           "--min-sdk-version", "24",
           "--target-sdk-version", "36",
           "--version-code", str(VERSION_CODE),
           "--version-name", VERSION_NAME,
           "--replace-version",
           "--auto-add-overlay",
           "--java", gen_r,
           "--output-text-symbols", os.path.join(OUT, "R.txt"),
           "--no-auto-version",
           ]
    if extra_pkgs:
        cmd += ["--extra-packages", ":".join(extra_pkgs)]
    # App resources are the positional base; library/plugin resources go via -R,
    # which merges duplicate styleables by union (positional inputs conflict).
    # flats[0] is app.zip, flats[1] is plugin.zip, rest are AAR zips.
    cmd += [flats[0]]
    for f in flats[1:]:
        cmd += ["-R", f]
    run(cmd)
    return linked_apk, gen_r

def write_buildconfigs(gen_r):
    # app BuildConfig
    d = os.path.join(gen_r, "me", "yiwei", "ai")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "BuildConfig.java"), "w") as f:
        f.write('package me.yiwei.ai;\npublic final class BuildConfig {\n'
                '  public static final boolean DEBUG = true;\n'
                '  public static final String APPLICATION_ID = "me.yiwei.ai";\n'
                '  public static final String BUILD_TYPE = "debug";\n'
                '  public static final int VERSION_CODE = 1000;\n'
                '  public static final String VERSION_NAME = "0.1.0";\n}\n')
    # tauri-api BuildConfig
    d2 = os.path.join(gen_r, "app", "tauri")
    os.makedirs(d2, exist_ok=True)
    with open(os.path.join(d2, "BuildConfig.java"), "w") as f:
        f.write('package app.tauri;\npublic final class BuildConfig {\n'
                '  public static final boolean DEBUG = true;\n'
                '  public static final String LIBRARY_PACKAGE_NAME = "app.tauri";\n'
                '  public static final String BUILD_TYPE = "debug";\n}\n')

def collect_kt_sources():
    srcs = []
    for base in [
        os.path.join(GEN, "app", "src", "main", "java"),
        os.path.join(PLUGIN, "src", "main", "java"),
        os.path.join(TAURI_API, "src", "main", "java"),
        # tauri-plugin-notification Android sources (v0.6.0, cargo registry)
        os.path.join(NOTIF, "src", "main", "java"),
    ]:
        for root, _, files in os.walk(base):
            for fn in files:
                if fn.endswith(".kt"):
                    srcs.append(os.path.join(root, fn))
    return sorted(set(srcs))

def kotlin_classpath():
    jars = []
    for fn in sorted(os.listdir(os.path.join(MB, "libs"))):
        if not fn.endswith(".jar"):
            continue
        if fn.startswith("org.json."):
            continue
        if fn.startswith("org.jetbrains.kotlin.kotlin-stdlib"):
            continue  # kotlinc bundles its own stdlib
        if fn.startswith("org.jetbrains.kotlinx.kotlinx-coroutines-core"):
            continue  # kotlinc bundles coroutines-core
        jars.append(os.path.join(MB, "libs", fn))
    jars.append(ANDROID_JAR)
    return ":".join(jars)

def compile_kotlin(gen_r):
    classes = os.path.join(OUT, "classes")
    shutil.rmtree(classes, ignore_errors=True)
    os.makedirs(classes)
    java_srcs = []
    for root, _, files in os.walk(gen_r):
        for fn in files:
            if fn.endswith(".java"):
                java_srcs.append(os.path.join(root, fn))
    srcs = collect_kt_sources()
    print(f"kotlin sources: {len(srcs)} kt + {len(java_srcs)} java", flush=True)
    cmd = [KOTLINC, "-jvm-target", "1.8", "-d", classes,
           "-cp", kotlin_classpath()] + srcs + java_srcs
    run(cmd)
    return classes

def compile_java(gen_r, classes):
    """Compile the aapt2-generated .java sources (R.java, BuildConfig.java,
    Manifest.java) with javac, into the same classes/ dir, before d8.

    kotlinc 2.2.10 silently discards ALL .java inputs (exit code 0, no
    warning) -- verified 2026-12-08: even a trivial Foo.java passed to
    kotlinc produced no Foo.class. The R classes were therefore missing
    from dex and the app crashed at startup in InitializationProvider
    .onCreate (NoClassDefFoundError: androidx.startup.R$string).
    NOTE: -encoding UTF-8 is required: R.java comments contain non-ASCII
    characters and javac otherwise fails with an encoding error.
    """
    java_srcs = []
    for root, _, files in os.walk(gen_r):
        for fn in files:
            if fn.endswith(".java"):
                java_srcs.append(os.path.join(root, fn))
    if not java_srcs:
        raise SystemExit("no generated .java sources found under gen-r")
    print(f"javac sources: {len(java_srcs)} java", flush=True)
    cmd = [JAVAC, "-encoding", "UTF-8", "-cp", ANDROID_JAR,
           "-d", classes] + sorted(java_srcs)
    run(cmd)
    # fail loudly if javac produced nothing (same silent-drop class of bug)
    got = []
    for root, _, files in os.walk(classes):
        for fn in files:
            if fn in ("R.class", "R$string.class", "BuildConfig.class"):
                got.append(os.path.join(root, fn))
    if not got:
        raise SystemExit("javac produced no R/BuildConfig classes -- aborting")
    print(f"javac OK: {len(got)} R/BuildConfig classes in {classes}", flush=True)
    return classes

def dex(classes):
    dex_out = os.path.join(OUT, "dex")
    shutil.rmtree(dex_out, ignore_errors=True)
    os.makedirs(dex_out)
    # d8 rejects a bare classes dir (META-INF/*.kotlin_module is an
    # "unsupported source file type"); jar it first.
    classes_jar = os.path.join(OUT, "classes.jar")
    with zipfile.ZipFile(classes_jar, "w", zipfile.ZIP_DEFLATED) as z:
        for root, _, files in os.walk(classes):
            for fn in files:
                p = os.path.join(root, fn)
                z.write(p, os.path.relpath(p, classes))
    inputs = [classes_jar]
    for fn in sorted(os.listdir(os.path.join(MB, "libs"))):
        if not fn.endswith(".jar"):
            continue
        if fn.startswith("org.json."):
            continue
        if fn.startswith("org.jetbrains.kotlin.kotlin-stdlib"):
            continue
        if fn.startswith("org.jetbrains.kotlinx.kotlinx-coroutines-core"):
            continue
        inputs.append(os.path.join(MB, "libs", fn))
    # kotlin stdlib + annotations from kotlinc's own lib
    # (kotlinx-coroutines-android stays in libs/ and is picked up by the loop above)
    inputs.append(os.path.join(MB, "kotlinc", "lib", "kotlin-stdlib.jar"))
    inputs.append(os.path.join(MB, "kotlinc", "lib", "annotations-13.0.jar"))
    inputs.append(os.path.join(MB, "kotlinc", "lib", "kotlinx-coroutines-core-jvm.jar"))
    # d8 rejects duplicate classes across inputs (e.g. annotations-13.0 vs
    # org.jetbrains:annotations 23.0.0). Keep the first occurrence of each class
    # (app classes first, then libs, then kotlinc's own jars) and strip the
    # duplicates from later jars into filtered copies.
    filtered_dir = os.path.join(OUT, "dex-inputs")
    shutil.rmtree(filtered_dir, ignore_errors=True)
    os.makedirs(filtered_dir)
    seen_classes = set()
    final_inputs = []
    for i, path in enumerate(inputs):
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
        dup = set()
        for n in names:
            if not n.endswith(".class"):
                continue
            if n.endswith("module-info.class"):
                continue
            if n in seen_classes:
                dup.add(n)
            else:
                seen_classes.add(n)
        if not dup:
            final_inputs.append(path)
            continue
        out_jar = os.path.join(filtered_dir, f"{i}-{os.path.basename(path)}")
        with zipfile.ZipFile(path) as zin, \
             zipfile.ZipFile(out_jar, "w", zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                if item.filename in dup:
                    continue
                zout.writestr(item, zin.read(item.filename))
        print(f"filtered {len(dup)} duplicate classes from {os.path.basename(path)}",
              flush=True)
        final_inputs.append(out_jar)
    cmd = [JAVA, "-Xmx1024m", "-cp", D8_JAR, "com.android.tools.r8.D8",
           "--lib", ANDROID_JAR, "--min-api", "24",
           "--output", dex_out] + final_inputs
    run(cmd)
    return dex_out

REQUIRED_DEX_CLASSES = [
    # 扫码（zxing core，曾经因 api 作用域被解析器漏掉而缺失）
    "Lcom/google/zxing/BarcodeFormat;",
    "Lcom/google/zxing/MultiFormatReader;",
    "Lcom/google/zxing/common/BitMatrix;",
    # emoji2 flatbuffer（曾经因 AAR 内嵌 repackaged.jar 未解包而缺失）
    "Landroidx/emoji2/text/flatbuffer/MetadataList;",
    "Landroidx/emoji2/text/flatbuffer/MetadataItem;",
    # 其它关键类
    "Lcom/journeyapps/barcodescanner/DecoratedBarcodeView;",
    "Landroidx/emoji2/text/EmojiCompatInitializer;",
    # R / BuildConfig classes (kotlinc silently dropped ALL generated .java
    # in build13 -> dex had 0 R classes -> startup NoClassDefFoundError)
    "Lme/yiwei/ai/R;",
    "Landroidx/startup/R$string;",
    "Landroidx/appcompat/R;",
    "Lme/yiwei/ai/BuildConfig;",
    # tauri-plugin-notification (v0.6.0): missing its Android classes killed
    # build15 at startup in WryActivity.getAppClass
    "Lapp/tauri/notification/NotificationPlugin;",
    "Lapp/tauri/notification/TauriNotificationManager;",
]

def _dex_defined_classes(dex_path):
    """Parse a .dex file and return the set of class descriptors in class_defs."""
    import struct as _st
    with open(dex_path, "rb") as f:
        d = f.read()
    ints = _st.unpack_from("<20I", d, 32)
    # header ints: file_size, header_size, endian, link_size, link_off,
    # map_off, string_ids_size, string_ids_off, type_ids_size, type_ids_off,
    # proto_ids_size, proto_ids_off, field_ids_size, field_ids_off,
    # method_ids_size, method_ids_off, class_defs_size, class_defs_off, ...
    string_ids_off, type_ids_off = ints[7], ints[9]
    class_defs_size, class_defs_off = ints[16], ints[17]

    def get_str(idx):
        off = _st.unpack_from("<I", d, string_ids_off + idx * 4)[0]
        i, ln, shift = off, 0, 0
        while True:
            b = d[i]
            i += 1
            ln |= (b & 0x7F) << shift
            if not b & 0x80:
                break
            shift += 7
        return d[i:i + ln].decode("utf-8", "replace")

    defined = set()
    for i in range(class_defs_size):
        class_idx = _st.unpack_from("<I", d, class_defs_off + i * 32)[0]
        sidx = _st.unpack_from("<I", d, type_ids_off + class_idx * 4)[0]
        defined.add(get_str(sidx))
    return defined

def verify_dex_classes(dex_out):
    """Fail the build if a class the app needs at runtime is not defined in dex.
    A mere string reference (e.g. in a method signature) does not count:
    only class_defs entries count, so a missing jar is caught here, not on the phone."""
    defined = set()
    for fn in sorted(os.listdir(dex_out)):
        if fn.endswith(".dex"):
            defined |= _dex_defined_classes(os.path.join(dex_out, fn))
    missing = [c for c in REQUIRED_DEX_CLASSES if c not in defined]
    if missing:
        raise SystemExit(
            "DEX VERIFICATION FAILED — missing classes (would crash at runtime):\n"
            + "\n".join("  " + c for c in missing)
        )
    print(f"dex verification OK: {len(REQUIRED_DEX_CLASSES)} required classes defined "
          f"({len(defined)} total)", flush=True)

def package_apk(linked_apk, dex_out):
    apk = os.path.join(OUT, "yiwei-ai-debug-unaligned.apk")
    shutil.copy(linked_apk, apk)
    with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
        # dex
        for fn in sorted(os.listdir(dex_out)):
            if fn.endswith(".dex"):
                z.write(os.path.join(dex_out, fn), fn)
        # assets: frontend dist + tauri.conf.json
        dist = os.path.join(APP, "dist")
        for root, _, files in os.walk(dist):
            for fn in files:
                p = os.path.join(root, fn)
                arc = "assets/" + os.path.relpath(p, dist)
                z.write(p, arc)
        z.write(os.path.join(GEN, "app", "src", "main", "assets", "tauri.conf.json"),
                "assets/tauri.conf.json")
        # native lib (stored, uncompressed - zipalign aligns it)
        # Debug Rust .so carries ~130MB of debug symbols; strip a COPY (the
        # target-dir original is untouched) so the APK stays transferable.
        so_src = os.path.join(APP, "src-tauri", "target",
                              "aarch64-linux-android", "debug", "libyiwei_ai_lib.so")
        so_stripped = os.path.join(OUT, "libyiwei_ai_lib.so")
        shutil.copy(so_src, so_stripped)
        strip = os.path.join(SDK, "ndk", "30.0.16248370", "toolchains", "llvm",
                             "prebuilt", "linux-x86_64", "bin", "llvm-strip")
        if os.path.exists(strip):
            run([strip, so_stripped])
        zinfo = zipfile.ZipInfo("lib/arm64-v8a/libyiwei_ai_lib.so")
        zinfo.compress_type = zipfile.ZIP_STORED
        zinfo.external_attr = 0o644 << 16
        with open(so_stripped, "rb") as f:
            z.writestr(zinfo, f.read())
    aligned = os.path.join(OUT, "yiwei-ai-debug.apk")
    run([ZIPALIGN, "-f", "-p", "4", apk, aligned])
    return aligned

def sign_apk(apk):
    ks = os.path.join(MB, "debug.keystore")
    if not os.path.exists(ks):
        run([KEYTOOL, "-genkeypair",
             "-keystore", ks, "-alias", "androiddebugkey", "-keyalg", "RSA",
             "-keysize", "2048", "-validity", "10000",
             "-storepass", "android", "-keypass", "android",
             "-dname", "CN=Android Debug,O=Android,C=US"])
    run([APKSIGNER, "sign", "--ks", ks, "--ks-pass", "pass:android",
         "--key-pass", "pass:android", "--out", apk + ".signed", apk])
    os.replace(apk + ".signed", apk)
    run([APKSIGNER, "verify", "--verbose", apk])

def main():
    os.makedirs(OUT, exist_ok=True)
    shutil.rmtree(os.path.join(MB, "aar"), ignore_errors=True)
    shutil.rmtree(os.path.join(MB, "aar-res"), ignore_errors=True)
    pkgs = extract_aars()
    print(f"AAR library packages ({len(pkgs)}): {pkgs}", flush=True)
    manifest = merge_manifests()
    print("merged manifest:", manifest, flush=True)
    linked_apk, gen_r = compile_resources(manifest, pkgs)
    write_buildconfigs(gen_r)
    classes = compile_kotlin(gen_r)
    compile_java(gen_r, classes)
    dex_out = dex(classes)
    verify_dex_classes(dex_out)
    apk = package_apk(linked_apk, dex_out)
    sign_apk(apk)
    print("APK:", apk, flush=True)
    run(["sha256sum", apk])
    run([AAPT2, "dump", "badging", apk])

if __name__ == "__main__":
    main()
