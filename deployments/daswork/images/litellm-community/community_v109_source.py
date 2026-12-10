"""Git source shared by the community image build and its pricing contract."""

from pathlib import Path
import subprocess


REPO = Path(__file__).resolve().parents[4]
BASELINE = "60994805fe6fe0b4f27c4bd7a9a91053152166a1"
SOURCE_TREE = "d44eb4226d2b6b252151b35aa41f14ecaac134b2"
CORE_VERSION = "1.109.1"
PRICING_CATALOG = "litellm/model_prices_and_context_window_backup.json"
PRICING_TYPES = "litellm/types/utils.py"


def git(*arguments):
    return subprocess.run(["git", "-C", str(REPO), *arguments], check=True, capture_output=True)


def verify_source_tree():
    if git("rev-parse", f"{BASELINE}:litellm").stdout.decode().strip() != SOURCE_TREE:
        raise RuntimeError("Unexpected LiteLLM source tree for the fixed baseline")
