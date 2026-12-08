# Coventry city centre

Open `http://localhost:5173/?town=coventry` with the local dev server running.
This pedestrian layout uses mapped streets and walkways rather than the town
generator's Cartesian grid. Car traffic, traffic signals and the street race
depend on the grid. The Coventry variant uses the walking simulation.

The area spans approximately 1 km² around Broadgate. The extract bounds in
west, south, east, north order are −1.51793, 52.40355, −1.50319, 52.41255.
There are 1,367 road and path sections, 460 building estimates, 5,957 walking
nodes and 36 mapped opening timetables. Building geometry is simplified to
inset axis-aligned footprints and estimated heights. A building represents one
venue even if several shops share it. Venue names are generic.

The converter reads weekly hours, split shifts, overnight intervals and 24/7
service. For unmapped hours and unsupported calendars, the town uses its
existing defaults by building type. Holidays and seasonal times are outside
the town calendar.

```powershell
New-Item -ItemType Directory -Force -Path experiments/runs/osm | Out-Null
curl.exe --fail "https://api.openstreetmap.org/api/0.6/map?bbox=-1.51793,52.40355,-1.50319,52.41255" -o experiments/runs/osm/coventry.osm
.\.venv\Scripts\python.exe -m scripts.import_coventry experiments/runs/osm/coventry.osm
```

The shipped layout stores the source extract's SHA-256. A later download may
contain map edits. Keep Coventry out of training when using it as a held-out
real town. The community evaluator can report it separately from seeds 42 and 77.
[Evaluation protocol](COMMUNITY_EXPERIMENT.md)

Map data © OpenStreetMap contributors. The derived layout database is
distributed under ODbL 1.0. [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)
· [ODbL 1.0 licence](https://opendatacommons.org/licenses/odbl/1-0/)
