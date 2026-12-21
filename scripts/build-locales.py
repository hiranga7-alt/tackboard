#!/usr/bin/env python3
"""Builds src/i18n/locales/<lang>.json from translation TSVs.

Usage: python3 scripts/build-locales.py   (reads scripts/i18n/)

Each TSV line is "<key>\t<translation>". Numeric keys index the original
extracted list (strings2.json); "x<n>" keys index the final English list.
Output JSON maps English text -> translated text. Keys containing {0}, {1}...
are patterns; the runtime matches them with regexes.
"""
import json, os, re, sys

LANGS = ["es", "de", "ja", "zh-CN", "zh-TW", "id", "ms", "si"]

# Strings built from a fixed set of words in the code. Expanded here so the
# runtime only needs exact matches for them.
EXTRA = {
    "Hide AI prompt bar": dict(es="Ocultar la barra de IA", de="KI-Eingabeleiste ausblenden", ja="AI プロンプトバーを隠す", **{"zh-CN": "隐藏 AI 提示栏", "zh-TW": "隱藏 AI 提示列"}, id="Sembunyikan bilah perintah AI", ms="Sembunyikan bar gesaan AI", si="AI විධාන තීරුව සඟවන්න"),
    "Show AI prompt bar": dict(es="Mostrar la barra de IA", de="KI-Eingabeleiste einblenden", ja="AI プロンプトバーを表示", **{"zh-CN": "显示 AI 提示栏", "zh-TW": "顯示 AI 提示列"}, id="Tampilkan bilah perintah AI", ms="Tunjukkan bar gesaan AI", si="AI විධාන තීරුව පෙන්වන්න"),
    "Hide boards sidebar": dict(es="Ocultar la barra lateral de tableros", de="Board-Seitenleiste ausblenden", ja="ボードのサイドバーを隠す", **{"zh-CN": "隐藏白板侧边栏", "zh-TW": "隱藏白板側邊欄"}, id="Sembunyikan bilah samping papan", ms="Sembunyikan bar sisi papan", si="පුවරු පැති තීරුව සඟවන්න"),
    "Show boards sidebar": dict(es="Mostrar la barra lateral de tableros", de="Board-Seitenleiste einblenden", ja="ボードのサイドバーを表示", **{"zh-CN": "显示白板侧边栏", "zh-TW": "顯示白板側邊欄"}, id="Tampilkan bilah samping papan", ms="Tunjukkan bar sisi papan", si="පුවරු පැති තීරුව පෙන්වන්න"),
    "Turn on smart guides": dict(es="Activar guías inteligentes", de="Intelligente Hilfslinien einschalten", ja="スマートガイドをオン", **{"zh-CN": "开启智能参考线", "zh-TW": "開啟智慧參考線"}, id="Aktifkan panduan pintar", ms="Hidupkan panduan pintar", si="ස්මාර්ට් මාර්ගෝපදේශ ක්‍රියාත්මක කරන්න"),
    "Turn off smart guides": dict(es="Desactivar guías inteligentes", de="Intelligente Hilfslinien ausschalten", ja="スマートガイドをオフ", **{"zh-CN": "关闭智能参考线", "zh-TW": "關閉智慧參考線"}, id="Nonaktifkan panduan pintar", ms="Matikan panduan pintar", si="ස්මාර්ට් මාර්ගෝපදේශ අක්‍රිය කරන්න"),
    "Turn on snap to grid": dict(es="Activar ajuste a la cuadrícula", de="Am Raster ausrichten einschalten", ja="グリッドにスナップをオン", **{"zh-CN": "开启对齐网格", "zh-TW": "開啟對齊格線"}, id="Aktifkan tempel ke kisi", ms="Hidupkan lekap ke grid", si="ජාලකයට ඇලවීම ක්‍රියාත්මක කරන්න"),
    "Turn off snap to grid": dict(es="Desactivar ajuste a la cuadrícula", de="Am Raster ausrichten ausschalten", ja="グリッドにスナップをオフ", **{"zh-CN": "关闭对齐网格", "zh-TW": "關閉對齊格線"}, id="Nonaktifkan tempel ke kisi", ms="Matikan lekap ke grid", si="ජාලකයට ඇලවීම අක්‍රිය කරන්න"),
    "straight": dict(es="recta", de="gerade", ja="直線", **{"zh-CN": "直线", "zh-TW": "直線"}, id="lurus", ms="lurus", si="සෘජු"),
    "elbow": dict(es="en ángulo", de="gewinkelt", ja="カギ線", **{"zh-CN": "折线", "zh-TW": "折線"}, id="siku", ms="siku", si="වැලමිට"),
    "curve": dict(es="curva", de="gebogen", ja="曲線", **{"zh-CN": "曲线", "zh-TW": "曲線"}, id="lengkung", ms="lengkung", si="වක්‍ර"),
    "straight line": dict(es="Línea recta", de="Gerade Linie", ja="直線", **{"zh-CN": "直线", "zh-TW": "直線"}, id="Garis lurus", ms="Garisan lurus", si="සෘජු රේඛාව"),
    "elbow line": dict(es="Línea en ángulo", de="Gewinkelte Linie", ja="カギ線", **{"zh-CN": "折线", "zh-TW": "折線"}, id="Garis siku", ms="Garisan siku", si="වැලමිට රේඛාව"),
    "curve line": dict(es="Línea curva", de="Gebogene Linie", ja="曲線", **{"zh-CN": "曲线", "zh-TW": "曲線"}, id="Garis lengkung", ms="Garisan lengkung", si="වක්‍ර රේඛාව"),
    "none": dict(es="ninguna", de="keine", ja="なし", **{"zh-CN": "无", "zh-TW": "無"}, id="tidak ada", ms="tiada", si="නැත"),
    "end": dict(es="al final", de="am Ende", ja="終点", **{"zh-CN": "终点", "zh-TW": "終點"}, id="ujung", ms="hujung", si="අගින්"),
    "both": dict(es="ambos extremos", de="beide Enden", ja="両端", **{"zh-CN": "两端", "zh-TW": "兩端"}, id="kedua ujung", ms="kedua-dua hujung", si="දෙපසින්"),
    "Arrowheads: none": dict(es="Puntas de flecha: ninguna", de="Pfeilspitzen: keine", ja="矢印：なし", **{"zh-CN": "箭头：无", "zh-TW": "箭頭：無"}, id="Mata panah: tidak ada", ms="Kepala anak panah: tiada", si="ඊතල හිස්: නැත"),
    "Arrowheads: end": dict(es="Puntas de flecha: al final", de="Pfeilspitzen: am Ende", ja="矢印：終点", **{"zh-CN": "箭头：终点", "zh-TW": "箭頭：終點"}, id="Mata panah: ujung", ms="Kepala anak panah: hujung", si="ඊතල හිස්: අගින්"),
    "Arrowheads: both": dict(es="Puntas de flecha: ambos extremos", de="Pfeilspitzen: beide Enden", ja="矢印：両端", **{"zh-CN": "箭头：两端", "zh-TW": "箭頭：兩端"}, id="Mata panah: kedua ujung", ms="Kepala anak panah: kedua-dua hujung", si="ඊතල හිස්: දෙපසින්"),
    "Align left": dict(es="Alinear a la izquierda", de="Linksbündig", ja="左揃え", **{"zh-CN": "左对齐", "zh-TW": "靠左對齊"}, id="Rata kiri", ms="Jajar kiri", si="වමට පෙළගසන්න"),
    "Align centre": dict(es="Centrar", de="Zentriert", ja="中央揃え", **{"zh-CN": "居中对齐", "zh-TW": "置中對齊"}, id="Rata tengah", ms="Jajar tengah", si="මැදට පෙළගසන්න"),
    "Align right": dict(es="Alinear a la derecha", de="Rechtsbündig", ja="右揃え", **{"zh-CN": "右对齐", "zh-TW": "靠右對齊"}, id="Rata kanan", ms="Jajar kanan", si="දකුණට පෙළගසන්න"),
    "delete": dict(es="eliminar", de="löschen", ja="削除", **{"zh-CN": "删除", "zh-TW": "刪除"}, id="menghapus", ms="memadam", si="මකා දැමීමට"),
    "leave": dict(es="salir de", de="verlassen", ja="退出", **{"zh-CN": "退出", "zh-TW": "退出"}, id="meninggalkan", ms="meninggalkan", si="ඉවත් වීමට"),
    "Leave": dict(es="Salir", de="Verlassen", ja="退出", **{"zh-CN": "退出", "zh-TW": "退出"}, id="Tinggalkan", ms="Tinggalkan", si="ඉවත් වන්න"),
}


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    tdir = os.path.join(here, "i18n")
    s2, en = os.path.join(tdir, "strings2.json"), os.path.join(tdir, "en.json")
    # extra.tsv: one row per English string, one column per language.
    rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(tdir, "extra.tsv"), encoding="utf8") if l.strip()]
    head, rows = rows[0], rows[1:]
    for r in rows:
        if len(r) != len(head):
            raise SystemExit(f"extra.tsv: wrong column count in {r[0]!r}")
        EXTRA.setdefault(r[0], {}).update({head[i]: r[i] for i in range(1, len(head))})
    old = json.load(open(s2, encoding="utf8"))
    new = json.load(open(en, encoding="utf8"))
    outdir = os.path.join(here, "..", "src", "i18n", "locales")
    os.makedirs(outdir, exist_ok=True)
    for lang in LANGS:
        d = {}
        for line in open(os.path.join(tdir, f"{lang}.tsv"), encoding="utf8"):
            line = line.rstrip("\n")
            if not line:
                continue
            k, v = line.split("\t", 1)
            src = new[int(k[1:])] if k.startswith("x") else old[int(k)]
            if src == v:
                continue
            a = sorted(re.findall(r"\{\d\}", src))
            b = sorted(re.findall(r"\{\d\}", v))
            if a != b:
                raise SystemExit(f"{lang} {k}: placeholders differ: {src!r} -> {v!r}")
            d[src] = v
        for k, per in EXTRA.items():
            if lang in per:
                a, b = sorted(re.findall(r"\{\d\}", k)), sorted(re.findall(r"\{\d\}", per[lang]))
                if a != b and not (k == "{0} selected item{1}"):
                    raise SystemExit(f"{lang} extra {k!r}: placeholders differ")
                d[k] = per[lang]
        with open(os.path.join(outdir, f"{lang}.json"), "w", encoding="utf8") as f:
            json.dump(dict(sorted(d.items())), f, ensure_ascii=False, indent=0)
        print(lang, len(d))


if __name__ == "__main__":
    main()
