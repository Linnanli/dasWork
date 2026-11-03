from pathlib import Path
import json
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[4]
out = Path(__file__).resolve().parent
name, *command = sys.argv[1:]
metadata = {"command": command, "state": "RUNNING"}
path = out / f"{name}-meta.json"
assert not path.exists()
path.write_text(json.dumps(metadata, indent=2) + "\n")
started = time.monotonic()
with (out / f"{name}.log").open("wb") as log:
    result = subprocess.run(command, cwd=root, stdout=log, stderr=subprocess.STDOUT)
metadata.update(state="FINISHED", exitCode=result.returncode,
                elapsedSeconds=round(time.monotonic() - started, 2))
path.write_text(json.dumps(metadata, indent=2) + "\n")
print(json.dumps({"check": name, **metadata}))
sys.exit(result.returncode)
