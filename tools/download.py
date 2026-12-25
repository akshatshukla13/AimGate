"""Download the GATE CSE 2027 volumes into pdfs/ and verify their checksums."""
import hashlib
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

API = "https://api.github.com/repos/GATEOverflow/GO-PDFs/releases/tags/gatecse-2027"
OUT = Path(__file__).resolve().parent.parent / "pdfs"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "aimgate-extractor"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read()


def fetch(asset):
    path = OUT / asset["name"]
    want = (asset.get("digest") or "").removeprefix("sha256:")
    if path.exists() and want and hashlib.sha256(path.read_bytes()).hexdigest() == want:
        return f"{path.name}: up to date"
    data = get(asset["browser_download_url"])
    if want and hashlib.sha256(data).hexdigest() != want:
        raise RuntimeError(f"{path.name}: checksum mismatch")
    path.write_bytes(data)
    return f"{path.name}: downloaded"


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    assets = [a for a in json.loads(get(API))["assets"] if a["name"].endswith(".pdf")]
    with ThreadPoolExecutor(3) as pool:
        print("\n".join(pool.map(fetch, assets)))
