"""Scratch narration from Microsoft Edge's online voices (edge-tts, unofficial): python edge.py jobs.json"""
import asyncio
import sys

from common import die, read_json


async def main():
    try:
        import edge_tts
    except ImportError:
        die('edge-tts is not installed: "studio setup --edge"')
    job = read_json(sys.argv[1])
    for j in job["jobs"]:
        await edge_tts.Communicate(j["text"], job["voice"], rate=job["rate"]).save(j["out"])


asyncio.run(main())
