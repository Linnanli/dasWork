"""Run in the isolated SkillSpector image against the generated test archives."""
import asyncio
import hashlib
import json
from pathlib import Path
import sys
from zipfile import ZipFile

from skillspector.graph import graph


async def check(path: Path) -> None:
    state = await graph.ainvoke({
        "input_path": str(path), "allow_git_credentials": False, "output_format": "json",
        "use_llm": False, "llm_requested": False,
    })
    coverage = state["analysis_completeness"]
    with ZipFile(path) as bundle:
        files = {file.filename for file in bundle.infolist() if not file.is_dir()}
    components = set(state["components"])
    missing = files - components
    print(json.dumps({
        "sample": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "components": sorted(components), "missing": sorted(missing),
        "inspected": coverage["fully_inspected_files"], "complete": coverage["is_complete"],
        "exceptions": [(event["path"], event["reason_code"]) for event in coverage["ledger_exceptions"]],
        "risk_score": state["risk_score"],
    }), flush=True)
    assert not missing and not coverage["entirely_uninspected_files"]
    if path.name.startswith("office-"):
        assert state["risk_score"] > 0
    else:
        assert coverage["is_complete"] and coverage["fully_inspected_files"] == len(files)
        assert state["risk_score"] == 0 and not coverage["limitations"]


async def main() -> None:
    for filename in sys.argv[1:]:
        await check(Path(filename))


if __name__ == "__main__":
    asyncio.run(main())
