#!/usr/bin/env python3
"""Golden outputs for the TS converter, from chatbot's spec-only converter (companion/card_v4.py).

Run with: python3 -I tools/golden/gen_golden.py [--chatbot ../chatbot]
The chatbot checkout is --chatbot <dir>, else env CCEDIT_CHATBOT, else ../chatbot.
Nothing in the chatbot checkout is written. Output is stable: sorted keys, no timestamps."""
import argparse
import json
import os
import pathlib
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve()
DEFAULT_FIXTURES = HERE.parents[2] / "fixtures" / "golden"


def dump(value) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True) + "\n"


def git(chatbot: pathlib.Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(chatbot), *args], capture_output=True, text=True, check=True).stdout.strip()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chatbot", default=None, help="path to a chatbot checkout (else $CCEDIT_CHATBOT, else ../chatbot)")
    parser.add_argument("--fixtures", default=str(DEFAULT_FIXTURES))
    args = parser.parse_args()
    chatbot = pathlib.Path(args.chatbot or os.environ.get("CCEDIT_CHATBOT") or "../chatbot").resolve()
    if not (chatbot / "companion" / "card_v4.py").is_file():
        print(f"no companion/card_v4.py under {chatbot}", file=sys.stderr)
        return 1
    sys.dont_write_bytecode = True  # never write __pycache__ into the chatbot checkout
    sys.path.insert(0, str(chatbot))
    from companion.card_v4 import fingerprint, v3_as_v4, v4_as_v3  # noqa: E402

    root = pathlib.Path(args.fixtures)
    out = root / "expected"
    out.mkdir(exist_ok=True)
    inputs = sorted((root / "inputs").glob("*.json"))
    for path in inputs:
        card = json.loads(path.read_text(encoding="utf-8"))
        v4 = v3_as_v4(card)
        (out / f"{path.stem}.v4.json").write_text(dump(v4), encoding="utf-8")
        (out / f"{path.stem}.v31.json").write_text(dump(v4_as_v3(v4)), encoding="utf-8")
    texts = json.loads((root / "fingerprint-texts.json").read_text(encoding="utf-8"))
    (out / "fingerprints.json").write_text(dump([[t, fingerprint(t)] for t in texts]), encoding="utf-8")
    manifest = {
        "chatbot_commit": git(chatbot, "rev-parse", "--short", "HEAD"),
        "card_v4_locally_changed": bool(git(chatbot, "status", "--porcelain", "--", "companion/card_v4.py")),
        "inputs": [p.name for p in inputs],
    }
    (root / "MANIFEST.json").write_text(dump(manifest), encoding="utf-8")
    print(f"{len(inputs)} cards, {len(texts)} fingerprints -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
