"""Git source shared by the community image build and its pricing contract."""

from pathlib import Path
import subprocess


REPO = Path(__file__).resolve().parents[4]
BASELINE = "6ea05df540989c837c841330504544ec6f499253"
SOURCE_TREE = "29df339ea8a546aad0fd3e3520def278ef24c04e"
CORE_VERSION = "1.114.2"
PRICING_CATALOG = "litellm/model_prices_and_context_window_backup.json"
PRICING_TYPES = "litellm/types/utils.py"


def git(*arguments):
    return subprocess.run(["git", "-C", str(REPO), *arguments], check=True, capture_output=True)


def verify_source_tree():
    if git("rev-parse", f"{BASELINE}:litellm").stdout.decode().strip() != SOURCE_TREE:
        raise RuntimeError("Unexpected LiteLLM source tree for the fixed baseline")
