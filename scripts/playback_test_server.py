"""Generate silent test patterns for the isolated browser test."""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from app.core.config import Settings
from app.main import create_app

with TemporaryDirectory() as folder:
    root = Path(folder)
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=320x180:rate=10",
            "-t",
            "20",
            "-c:v",
            "libvpx",
            "-deadline",
            "realtime",
            str(root / "pattern.webm"),
        ],
        check=True,
    )
    (root / "caption.vtt").write_text("WEBVTT\n\n00:00.000 --> 00:19.000\nTest caption\n")
    (root / "broken.webm").write_bytes(b"invalid video")
    manifest = root / "library.json"
    manifest.write_text(
        json.dumps(
            [
                dict(
                    reference="76aaad3c-0eb9-5e5c-a47c-d190a2b1300f",
                    key=key,
                    label=key,
                    released_at="2000-01-01T00:00:00Z",
                    sources=[{"file": "broken.webm"}, {"file": "pattern.webm", "quality": "180p"}],
                    subtitles=[{"language": "en", "file": "caption.vtt"}],
                )
                for key in ["1", "2"]
            ]
        )
    )
    if sys.argv[1:] == ["--collection"]:
        manifest.write_text('{"discover":"anilist-v1"}')
        pattern = (root / "pattern.webm").read_bytes()
        for title, episode in [(1, 1), (1, 2), (2, 1)]:
            (root / f"anilist-{title}.{episode}.20000101.ja.webm").write_bytes(pattern)
    settings = Settings(
        _env_file=None,
        playback_manifest=str(manifest),
        app_env="development",
        metadata_provider="fixture",
    )
    uvicorn.run(create_app(settings), host="127.0.0.1", port=8017)
