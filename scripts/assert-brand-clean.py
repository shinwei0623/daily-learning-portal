#!/usr/bin/env python3
"""確認建置成果不含宜蘭高中／員生合作社品牌（宜蘭縣地理內文除外）。"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

FORBIDDEN = re.compile(r"宜蘭高中|員生合作社|ylsh|shinwei0623|t231|衛生組", re.I)
TEXT_SUFFIXES = {".html", ".css", ".js", ".mjs", ".json", ".xml", ".svg", ".txt", ".md", ".map"}
HREF_ATTR = re.compile(r"""href\s*=\s*(["'])(.*?)\1""", re.I)
REPO_ROOT = Path(__file__).resolve().parent.parent
GAMES_DATA = REPO_ROOT / "src" / "data" / "games.json"


def allowed_game_hrefs() -> set[str]:
    """只允許遊戲研究室 11 款遊戲的完整 href，不含其他 shinwei0623／ylsh 網址。"""
    doc = json.loads(GAMES_DATA.read_text(encoding="utf-8"))
    urls = {str(item.get("url") or "").strip() for item in doc.get("items", [])}
    urls.discard("")
    if len(urls) != 11:
        raise SystemExit(f"遊戲研究室應有 11 個遊戲網址，目前是 {len(urls)} 個")
    return urls


def strip_allowed_game_hrefs(text: str, allowed: set[str]) -> str:
    def replace(match: re.Match[str]) -> str:
        quote, href = match.group(1), match.group(2)
        if href in allowed:
            return f"href={quote}{quote}"
        return match.group(0)

    return HREF_ATTR.sub(replace, text)


def check_text_files(root: Path) -> list[str]:
    hits = []
    allowed = allowed_game_hrefs()
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            text = path.read_text(encoding="utf-8", errors="ignore")
        scanned = strip_allowed_game_hrefs(text, allowed) if path.suffix.lower() == ".html" else text
        if FORBIDDEN.search(scanned):
            hits.append(str(path.relative_to(root)))
    return hits


def pdf_text(path: Path) -> str:
    try:
        out = subprocess.run(
            ["pdftotext", "-enc", "UTF-8", str(path), "-"],
            check=False,
            capture_output=True,
        )
        return (out.stdout or b"").decode("utf-8", errors="ignore")
    except FileNotFoundError:
        return ""


def check_pdfs(root: Path) -> list[str]:
    hits = []
    for path in root.rglob("*.pdf"):
        data = path.read_bytes()
        raw = data.decode("latin-1", errors="ignore")
        extracted = pdf_text(path)
        blob = extracted + "\n" + raw
        # UTF-8 / UTF-16 school strings inside the file
        for needle in (
            "宜蘭高中".encode("utf-8"),
            "員生合作社".encode("utf-8"),
            "ylsh".encode("ascii"),
            "YLSH".encode("ascii"),
            "shinwei0623".encode("ascii"),
            "t231".encode("ascii"),
            "T231".encode("ascii"),
            "衛生組".encode("utf-8"),
            "宜蘭高中".encode("utf-16-le"),
            "宜蘭高中".encode("utf-16-be"),
            "員生合作社".encode("utf-16-le"),
            "員生合作社".encode("utf-16-be"),
            "衛生組".encode("utf-16-le"),
            "衛生組".encode("utf-16-be"),
        ):
            if needle in data:
                hits.append(f"{path.relative_to(root)} (binary)")
                break
        else:
            if FORBIDDEN.search(extracted) or FORBIDDEN.search(raw):
                hits.append(f"{path.relative_to(root)} (text)")
    return hits


def main() -> int:
    if len(sys.argv) != 2:
        print("用法：assert-brand-clean.py <dist目錄>", file=sys.stderr)
        return 2
    root = Path(sys.argv[1]).resolve()
    if not root.is_dir():
        print(f"找不到目錄：{root}", file=sys.stderr)
        return 2
    hits = check_text_files(root) + check_pdfs(root)
    if hits:
        print("Charming 建置仍含學校或個人品牌字樣：", file=sys.stderr)
        for h in hits:
            print(f"  - {h}", file=sys.stderr)
        return 1
    print(f"通過：{root} 未發現宜蘭高中／員生合作社／ylsh／shinwei0623／T231／衛生組字樣")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
