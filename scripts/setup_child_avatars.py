"""Install the approved Rocketbox child avatars in the game's existing asset format."""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

from PIL import Image

REVISION = "0943055db6ec570bcef9f2c8b41c9e5467c808f9"
SOURCE = f"https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/{REVISION}/Assets/Avatars/Children"
DESTINATION = Path(__file__).resolve().parents[1] / "frontend/public/assets/people"
AVATARS = {"Female_Child_01": "cf001", "Male_Child_01": "cm001"}


def install(avatar: str, source: str, target: str):
    path = DESTINATION / avatar / target
    if path.exists():
        return
    with urlopen(f"{SOURCE}/{avatar}/{source}", timeout=60) as response:
        data = response.read()
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".part")
    if target.endswith(".jpg"):
        with Image.open(BytesIO(data)) as image:
            image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
            image.convert("RGB").save(temp, format="JPEG", quality=87 if "normal" in target else 89)
    else:
        temp.write_bytes(data)
    temp.replace(path)
    print(f"Installed {avatar}/{target}", flush=True)


def main():
    with ThreadPoolExecutor(max_workers=4) as pool:
        downloads = []
        for avatar, prefix in AVATARS.items():
            downloads.append(pool.submit(install, avatar, f"Export/{avatar}.fbx", f"{avatar}.fbx"))
            for part in ("body", "head"):
                for channel in ("color", "normal"):
                    name = f"{prefix}_{part}_{channel}"
                    downloads.append(pool.submit(install, avatar, f"Textures/{name}.tga", f"{name}.jpg"))
        for download in downloads:
            download.result()


if __name__ == "__main__":
    main()
