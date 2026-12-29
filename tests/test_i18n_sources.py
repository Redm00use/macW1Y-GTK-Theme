"""Guards against strings that bypass the shared dictionaries."""
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CYRILLIC = re.compile("[\u0400-\u04ff]")
DICTIONARY = json.loads((ROOT / "config/i18n/translations.json").read_text(encoding="utf-8"))
CALL = re.compile(
    r"""(?<![\w])(?:mac_tr|tf|tr|t)\(\s*(['"])([a-z][a-z0-9_]+)\1\s*,"""
    r"""(?:\s*\{[^{}\n]*\}\s*,)?\s*(?:f?(['"`])((?:\\.|(?!\3)[^\n])*)\3)?"""
)


def sources():
    names = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.splitlines()
    for name in names:
        path = ROOT / name
        if path.is_symlink() or "mac_i18n" in name or name == "bin/mac-i18n-verify":
            continue
        if name.endswith((".js", ".c")) or name.startswith("bin/"):
            try:
                yield name, path.read_text(encoding="utf-8")
            except (UnicodeDecodeError, FileNotFoundError):
                continue


class TranslationSources(unittest.TestCase):
    def test_used_keys_exist_and_fallbacks_are_english(self):
        problems = []
        for name, text in sources():
            for match in CALL.finditer(text):
                key, fallback = match[2], match[4] or ""
                if key not in DICTIONARY["en"]:
                    problems.append(f"{name}: missing key {key}")
                if CYRILLIC.search(fallback):
                    problems.append(f"{name}: Cyrillic fallback for {key}")
        self.assertEqual(problems, [])

    def test_russian_and_ukrainian_are_not_mixed(self):
        self.assertEqual([k for k, v in DICTIONARY["ru"].items() if re.search("[іїєґ]", v.lower())], [])
        self.assertEqual([k for k, v in DICTIONARY["uk"].items() if re.search("[ыэъё]", v.lower())], [])

    def test_format_specifiers_match(self):
        spec = re.compile(r"%[-.\d]*l*[dsuf]")
        for language, strings in DICTIONARY.items():
            for key, text in strings.items():
                self.assertEqual(spec.findall(text), spec.findall(DICTIONARY["en"][key]), f"{language}: {key}")

    def test_russian_settings_panels_are_complete(self):
        for overlay in ("control-center", "gnome-control-center-overlay"):
            base = ROOT / overlay / "locales"
            self.assertEqual({p.name for p in (base / "ru").iterdir()}, {p.name for p in (base / "en").iterdir()})


if __name__ == "__main__":
    unittest.main()
