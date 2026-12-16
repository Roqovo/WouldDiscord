#!/usr/bin/env python3
import argparse
import os
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from PIL import Image

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ANDROID_NS)


def run(cmd):
    print("+", " ".join(str(c) for c in cmd), flush=True)
    subprocess.run(cmd, check=True)


def ensure_perm(manifest_root, perm_name):
    for el in manifest_root.findall("uses-permission"):
        if el.get(f"{{{ANDROID_NS}}}name") == perm_name:
            return
    el = ET.Element("uses-permission")
    el.set(f"{{{ANDROID_NS}}}name", perm_name)
    manifest_root.insert(0, el)


def patch_manifest(manifest_path: Path):
    tree = ET.parse(manifest_path)
    root = tree.getroot()

    ensure_perm(root, "android.permission.FOREGROUND_SERVICE")
    ensure_perm(root, "android.permission.FOREGROUND_SERVICE_SPECIAL_USE")
    ensure_perm(root, "android.permission.POST_NOTIFICATIONS")

    app = root.find("application")
    if app is None:
        raise RuntimeError("No <application> tag in AndroidManifest.xml")

    app.set(f"{{{ANDROID_NS}}}label", "Would Discord")

    svc_name = "io.github.dovecoteescapee.byedpi.services.WouldVpnService"
    if not any(s.get(f"{{{ANDROID_NS}}}name") == svc_name for s in app.findall("service")):
        svc = ET.Element("service")
        svc.set(f"{{{ANDROID_NS}}}name", svc_name)
        svc.set(f"{{{ANDROID_NS}}}exported", "false")
        svc.set(f"{{{ANDROID_NS}}}permission", "android.permission.BIND_VPN_SERVICE")
        svc.set(f"{{{ANDROID_NS}}}foregroundServiceType", "specialUse")
        prop = ET.SubElement(svc, "property")
        prop.set(f"{{{ANDROID_NS}}}name", "android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE")
        prop.set(f"{{{ANDROID_NS}}}value", "Local DPI bypass VPN")
        inf = ET.SubElement(svc, "intent-filter")
        act = ET.SubElement(inf, "action")
        act.set(f"{{{ANDROID_NS}}}name", "android.net.VpnService")
        app.append(svc)

    act_name = "io.github.dovecoteescapee.byedpi.services.VpnPermissionActivity"
    if not any(a.get(f"{{{ANDROID_NS}}}name") == act_name for a in app.findall("activity")):
        act = ET.Element("activity")
        act.set(f"{{{ANDROID_NS}}}name", act_name)
        act.set(f"{{{ANDROID_NS}}}exported", "false")
        act.set(f"{{{ANDROID_NS}}}theme", "@android:style/Theme.Translucent.NoTitleBar")
        app.append(act)

    tree.write(manifest_path, encoding="utf-8", xml_declaration=True)


def replace_icons(dec_dir: Path, icon_png: Path):
    if not icon_png.exists():
        return
    src = Image.open(icon_png).convert("RGBA")
    replaced = 0
    for pattern in ("ic_launcher*.png", "ic_launcher*.webp", "ic_logo_square*.png", "ic_logo_square*.webp"):
        for img_path in dec_dir.rglob(pattern):
            try:
                with Image.open(img_path) as cur:
                    size = cur.size
                    fmt = "WEBP" if img_path.suffix.lower() == ".webp" else "PNG"
                resized = src.resize(size, Image.Resampling.LANCZOS)
                resized.save(img_path, format=fmt)
                replaced += 1
            except Exception as e:
                print(f"Warn: failed to replace {img_path}: {e}")
    print(f"Replaced {replaced} launcher/logo icons")


def inject_byedpi_libs(dec_dir: Path, byedpi_apk: Path):
    lib_root = dec_dir / "root" / "lib"
    existing_abis = [d.name for d in lib_root.iterdir() if d.is_dir()] if lib_root.exists() else []
    print("Target ABIs in APK:", existing_abis)
    if "arm64-v8a" not in existing_abis:
        raise RuntimeError(f"Expected arm64-v8a in Discord APK, found only: {existing_abis}")
    with zipfile.ZipFile(byedpi_apk, "r") as zf:
        for abi in existing_abis:
            for so in ("libbyedpi.so", "libhev-socks5-tunnel.so"):
                arc = f"lib/{abi}/{so}"
                if arc in zf.namelist():
                    out_path = lib_root / abi / so
                    out_path.parent.mkdir(parents=True, exist_ok=True)
                    out_path.write_bytes(zf.read(arc))
                    print(f"Injected {arc}")
    return existing_abis


def append_dex_to_apk(apk_path: Path, extra_dex: Path):
    with zipfile.ZipFile(apk_path, "r") as zin:
        names = zin.namelist()
    max_idx = 1
    for n in names:
        m = re.fullmatch(r"classes(\d*)\.dex", n)
        if m:
            idx = int(m.group(1)) if m.group(1) else 1
            if idx > max_idx:
                max_idx = idx
    if max_idx >= 5:
        print(f"Found {max_idx} DEX files (would-vpn already present); skipping duplicate append")
        return
    next_dex = f"classes{max_idx + 1}.dex"
    with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zout:
        zout.write(extra_dex, next_dex)
    print(f"Appended {extra_dex.name} as {next_dex}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--discord-input", required=True)
    p.add_argument("--apkeditor", required=True)
    p.add_argument("--lspatch", required=True)
    p.add_argument("--revenge-apk", required=True)
    p.add_argument("--would-xposed", required=True)
    p.add_argument("--byedpi-apk", required=True)
    p.add_argument("--vpn-dex", required=True)
    p.add_argument("--icon-png", required=True)
    p.add_argument("--output-apk", required=True)
    args = p.parse_args()

    work = Path("work_patch").resolve()
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)

    discord_in = Path(args.discord_input).resolve()
    merged_apk = work / "discord-merged.apk"
    if discord_in.suffix.lower() in (".xapk", ".apkm", ".apks"):
        splits_dir = work / "xapk_splits"
        splits_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(discord_in, "r") as zf:
            zf.extractall(splits_dir)
        arm64_splits = list(splits_dir.rglob("*arm64_v8a*.apk"))
        if arm64_splits:
            for unwanted in ("*armeabi_v7a*.apk", "*x86*.apk"):
                for f in splits_dir.rglob(unwanted):
                    print("Dropping non-arm64 split:", f.name)
                    f.unlink()
        run(["java", "-Xmx4g", "-jar", args.apkeditor, "m", "-i", str(splits_dir), "-o", str(merged_apk)])
    else:
        shutil.copy2(discord_in, merged_apk)

    dec_dir = work / "dec"
    run(["java", "-Xmx4g", "-jar", args.apkeditor, "d", "-t", "xml", "-i", str(merged_apk), "-o", str(dec_dir)])

    patch_manifest(dec_dir / "AndroidManifest.xml")
    replace_icons(dec_dir, Path(args.icon_png).resolve())
    existing_abis = inject_byedpi_libs(dec_dir, Path(args.byedpi_apk).resolve())

    edited_apk = work / "discord-edited.apk"
    run(["java", "-Xmx4g", "-jar", args.apkeditor, "b", "-i", str(dec_dir), "-o", str(edited_apk)])
    append_dex_to_apk(edited_apk, Path(args.vpn_dex).resolve())

    aligned_apk = work / "discord-aligned.apk"
    signed_apk = work / "discord-signed.apk"
    keystore = work / "would.keystore"

    sdk_root = os.environ.get("ANDROID_SDK_ROOT") or os.environ.get("ANDROID_HOME") or ""
    build_tools = sorted((Path(sdk_root) / "build-tools").glob("*")) if sdk_root else []
    bt_dir = build_tools[-1] if build_tools else None
    zipalign_bin = str(bt_dir / "zipalign") if bt_dir and (bt_dir / "zipalign").exists() else "zipalign"
    apksigner_bin = str(bt_dir / "apksigner") if bt_dir and (bt_dir / "apksigner").exists() else "apksigner"

    run([
        "keytool", "-genkeypair", "-noprompt",
        "-keystore", str(keystore),
        "-alias", "would",
        "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
        "-storepass", "woulddiscord", "-keypass", "woulddiscord",
        "-dname", "CN=WouldDiscord,O=Would,C=US"
    ])
    run([zipalign_bin, "-p", "-f", "4", str(edited_apk), str(aligned_apk)])
    run([
        apksigner_bin, "sign",
        "--ks", str(keystore),
        "--ks-pass", "pass:woulddiscord",
        "--key-pass", "pass:woulddiscord",
        "--out", str(signed_apk),
        str(aligned_apk)
    ])

    lsp_out = work / "lspatch_out"
    lsp_out.mkdir(parents=True, exist_ok=True)
    run([
        "java", "-Xmx4g", "-jar", args.lspatch,
        str(signed_apk),
        "-f",
        "-l", "1",
        "-m", str(Path(args.revenge_apk).resolve()),
        "-m", str(Path(args.would_xposed).resolve()),
        "-o", str(lsp_out)
    ])

    apks = list(lsp_out.glob("*.apk"))
    if not apks:
        raise RuntimeError("LSPatch produced no APK output")

    repack_dir = work / "final_repack_dir"
    if repack_dir.exists():
        shutil.rmtree(repack_dir)
    repack_dir.mkdir(parents=True)

    if shutil.which("7z"):
        run(["7z", "x", "-y", f"-o{repack_dir}", str(apks[0])])
    else:
        subprocess.run(["jar", "xf", str(apks[0])], cwd=str(repack_dir), check=True)

    meta_inf = repack_dir / "META-INF"
    if meta_inf.exists():
        for f in meta_inf.iterdir():
            if f.is_file() and (f.suffix.upper() in (".SF", ".RSA", ".DSA", ".EC") or f.name == "MANIFEST.MF"):
                f.unlink()

    repack_lib = repack_dir / "lib"
    allowed_abis = set(existing_abis)
    if repack_lib.exists():
        for abi_dir in list(repack_lib.iterdir()):
            if abi_dir.is_dir() and abi_dir.name not in allowed_abis:
                shutil.rmtree(abi_dir)

    repacked_apk = work / "discord-final-repacked.apk"
    aligned_final_apk = work / "discord-final-aligned.apk"
    out_apk = Path(args.output_apk).resolve()
    if repacked_apk.exists():
        repacked_apk.unlink()

    store_targets = []
    if (repack_dir / "resources.arsc").exists():
        store_targets.append("resources.arsc")
    if (repack_dir / "lib").exists():
        store_targets.append("lib")
    if (repack_dir / "assets" / "lspatch" / "so").exists():
        store_targets.append("assets/lspatch/so")
    if store_targets:
        subprocess.run(["zip", "-q", "-0", "-r", str(repacked_apk), *store_targets], cwd=str(repack_dir), check=True)
    subprocess.run(
        ["zip", "-q", "-r", "-u", str(repacked_apk), ".", "-x", "resources.arsc", "lib/*", "assets/lspatch/so/*"],
        cwd=str(repack_dir),
        check=True
    )

    run([zipalign_bin, "-p", "-f", "4", str(repacked_apk), str(aligned_final_apk)])
    run([
        apksigner_bin, "sign",
        "--v1-signing-enabled", "true",
        "--v2-signing-enabled", "true",
        "--v3-signing-enabled", "true",
        "--ks", str(keystore),
        "--ks-pass", "pass:woulddiscord",
        "--key-pass", "pass:woulddiscord",
        "--out", str(out_apk),
        str(aligned_final_apk)
    ])
    run([zipalign_bin, "-c", "-p", "4", str(out_apk)])
    run([apksigner_bin, "verify", "--verbose", str(out_apk)])
    print("Final patched APK:", args.output_apk, out_apk.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
