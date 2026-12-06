"""Write the town layout JSON that the browser and the simulation both load.

From the repo root:
    python -m scripts.export_city --seed 7
"""

from __future__ import annotations

import argparse
from pathlib import Path

from simulation.city import CityConfig, generate_city

DEFAULT_OUT = Path(__file__).resolve().parents[1] / "frontend" / "public" / "city" / "city_layout.json"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--theme", choices=("coastal", "british"), default="coastal")
    args = parser.parse_args()

    layout = generate_city(CityConfig(seed=args.seed, theme=args.theme))
    if args.theme == "british" and args.out == DEFAULT_OUT:
        args.out = DEFAULT_OUT.with_name("city_layout_uk.json")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    # Force LF so the committed file is byte-identical on Windows and Linux (CI diff check).
    exclude = {"theme"} if args.theme == "coastal" else None
    args.out.write_text(layout.model_dump_json(indent=1, exclude=exclude) + "\n", encoding="utf-8", newline="\n")
    print(
        f"Wrote {args.out} - {len(layout.buildings)} buildings, {len(layout.props)} props, "
        f"{len(layout.nav_nodes)} nav nodes, {len(layout.nav_edges)} nav edges, "
        f"{len(layout.destinations)} destinations"
    )


if __name__ == "__main__":
    main()
