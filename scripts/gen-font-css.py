#!/usr/bin/env python3
"""从 @fontsource/noto-sans-sc 生成仅 woff2 的 @font-face CSS。

原因：@fontsource 自带的 400/500/600/700.css 每个子集都同时引用 woff2 + woff，
woff 是现代 WebView 用不到的重复兜底（约占字体体积一半以上）。
本脚本只保留 woff2 引用与原有的 unicode-range / font-weight / font-display，
其余声明原样照搬。

用法：python3 scripts/gen-font-css.py
输出：src/fonts/noto-sans-sc-woff2.css
依赖：node_modules/@fontsource/noto-sans-sc（npm install 后就有）
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PKG = ROOT / "node_modules" / "@fontsource" / "noto-sans-sc"
OUT = ROOT / "src" / "fonts" / "noto-sans-sc-woff2.css"
WEIGHTS = ["400", "500", "600", "700"]

FACE_RE = re.compile(r"/\* [^*]+\*/\s*@font-face\s*\{[^}]*\}", re.S)


def main() -> None:
    blocks = []
    for w in WEIGHTS:
        css = (PKG / f"{w}.css").read_text(encoding="utf-8")
        for m in FACE_RE.finditer(css):
            block = m.group(0)
            # 只留 woff2：把 src 行换成单 woff2 引用（包路径，Vite 可解析）
            def _src_repl(sm: "re.Match[str]") -> str:
                return (
                    "src: url('@fontsource/noto-sans-sc/files/"
                    + sm.group(1)
                    + "') format('woff2');"
                )

            block2 = re.sub(
                r"src:\s*url\(\./files/([^)]+\.woff2)\) format\('woff2'\),"
                r" url\(\./files/[^)]+\.woff\) format\('woff'\);",
                _src_repl,
                block,
                count=1,
                flags=re.S,
            )
            assert "format('woff2')" in block2 and "format('woff')" not in block2, block2[:200]
            blocks.append(block2)
    header = (
        "/* 由 scripts/gen-font-css.py 从 @fontsource/noto-sans-sc 生成："
        "仅 woff2（现代 WebView 不需要 woff 兜底），"
        "400/500/600/700 四档、全部 unicode-range 子集原样保留。"
        "字体升级后重跑该脚本即可。 */\n"
    )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(header + "\n\n".join(blocks) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({len(blocks)} @font-face)")


if __name__ == "__main__":
    main()
