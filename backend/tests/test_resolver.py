from unittest.mock import AsyncMock, Mock

import pytest

from app.core.config import Settings
from app.modules.playback import resolver


@pytest.mark.parametrize(
    "env,existing", [("development", True), ("test", False), ("development", False)]
)
async def test_local_resolver_lifetime(tmp_path, monkeypatch, env, existing):
    path = tmp_path / "native.json"
    path.write_text('{"providers":"all"}')
    settings = Settings(
        _env_file=None,
        app_env=env,
        playback_anivexa_manifest=str(path),
        playback_anivexa_checkout="checkout",
    )
    spawn = Mock()
    spawn.return_value.poll.return_value = None
    monkeypatch.setenv("DATABASE_URL", "private")
    monkeypatch.setattr(resolver.subprocess, "Popen", spawn)
    monkeypatch.setattr(resolver, "ready", AsyncMock(side_effect=[existing, True]))
    async with resolver.local_resolver(settings):
        spawn.return_value.terminate.assert_not_called()
    if existing or env == "test":
        spawn.assert_not_called()
    else:
        spawn.assert_called_once()
        assert "DATABASE_URL" not in spawn.call_args.kwargs["env"]
        assert spawn.call_args.args[0][-2:] == ["checkout", str(path)]
        spawn.return_value.terminate.assert_called_once()
        spawn.return_value.wait.assert_called_once()
