import asyncio
import json
from pathlib import Path
from uuid import UUID

from litellm.integrations.custom_logger import CustomLogger


class LogoutGate(CustomLogger):
    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        root = Path("/test-native-faults")
        marker = root / "arm.json"
        try:
            identity = json.loads(marker.read_text())["id"]
            if str(UUID(identity)) != identity:
                raise ValueError("Invalid owned logout gate identity")
            marker.unlink()
        except FileNotFoundError:
            return
        (root / f"{identity}.arrived").touch()
        release = root / f"{identity}.release"
        async with asyncio.timeout(90):
            while not release.exists():
                await asyncio.sleep(0.025)


instance = LogoutGate()
