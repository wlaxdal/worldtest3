# worldtest3

One fantasy land, grown from a seed: an island ringed by sea, with lowland and hills, a range of mountains with snow on the peaks, rivers running from the heights to the sea, lakes in the hollows, woods, marsh, heath and dry steppe. It is made to be filled later with monsters, factions and events; this is only the land, with its seasons, weather, day and night, and sound. It grew out of [worldtest2](https://github.com/wlaxdal/worldtest2), and keeps its clock, seasons, weather and sky.

**No biomes.** What covers the ground at a place follows from what the place is like: how high, how steep, how wet and how wooded (`classify`, in `js/world.js`). So the land changes as it goes, the way real land does: wet ground near the rivers turns to marsh, woods thin out up the hills into heath, heath into scree and rock, rock into snow.

**Built to paint quickly.** worldtest2 worked out every pixel of its ground and took up to four seconds a piece on a slow laptop. Here each kind of ground has a small picture (a tile) painted once when the world loads, and a piece of ground is laid from those tiles by the graphics card through ragged masks, then shaded. A piece takes a few milliseconds, so the ground keeps up with the camera on a slow machine. The price is some repetition in the ground, which the shading, the drift of colour and the things lying about break up.

| | |
|---|---|
| Size | 1024 x 1024 cells, about a metre and a half each (a person about one cell). Half of it land |
| Ground | Deep water, shallow water, sand, marsh, bare earth, dry grass, grass, heath, woodland floor, scree, rock, snow |
| Water | The sea, lakes where hollows fill, and rivers that follow the real run of the land downhill, wider as more land drains into them |
| Trees | Oaks, birches and pines, some 20 to 35 thousand, thick in the woods and scattered in the open |
| Things lying about | Boulders, fallen trunks, pebbles, tufts, flowers, ferns, reeds, bushes, fallen leaves, mushrooms, shells, driftwood |

## Run it

```
node server.js
```

Then open http://localhost:5173 in a current desktop Chrome, Edge or Firefox. Add `?seed=12345` or `#s12345` to the address to grow a particular world; without it, each load grows a new one. It takes some seconds to grow.

**Controls.** Drag (or WASD / arrow keys) to move, the wheel to zoom, Q / E to turn, M for the map (click it to go there). The panel shows the date, the hour, the weather and the ground under the middle of the screen, and has buttons to force any weather, season or hour, to change the speed of time (up to 300x), grow another seed, and turn the sound on or off. Click anywhere once to start the sound.

## The seasons

The living ground has a picture for each season, and in the last third of each season it turns towards the next one's. Grass is fresh green and full of flowers in spring, deeper in summer with yellowing blades, olive in autumn and dull in winter; heath blooms purple at the end of summer; the woodland floor is bright with fallen leaves in autumn; reeds and sedge go to straw.

The broadleaf trees keep their own calendar: bare until their buds break early in spring, a fresh green deepening to summer's, turning red, orange and gold from late summer, and bare again when the leaves drop. Each tree turns in its own time, so a wood changes colour over days, not all at once. A fruit tree here and there blossoms in mid-spring. Pines stay green and hold snow.

In winter snow falls and lies on the land (spreading in drifts as it deepens and melting back in spring), and the lakes freeze over as the winter deepens and thaw in early spring. The sea and the rivers stay open.

## The sound

Everything is synthesised live in the browser, and follows what the camera is over: the wind, rustling in the woods, rain and its drips, thunder; the sea's wash and its waves breaking near the coast, the rush of a river close by; birdsong by day (most in spring and in the woods, a cuckoo in spring, few in winter, none in the rain), crickets on summer nights, frogs by the marsh and the lakes on spring evenings, and an owl in the woods at night.

## What's in it

| File | What it does |
|---|---|
| `js/config.js` | Tuning: the clock, the size of the world, how much is land, how many mountains, how many rivers, how big a lake must be, how thick the woods are, the camera's zoom and speed |
| `js/util.js` | Math, seeded random numbers, value noise (and noise that tiles) |
| `js/world.js` | Growing the world (`genWorld`): the land's shape, hills and ridged mountains, their heights spread the same way for every seed, the sea, the lakes and rivers (a flood that fills every hollow, then the land drained through each cell), how wet and wooded each place is, the ground (`classify`), and the trees, boulders and fallen trunks. Also where lying snow comes first (`snowMarks`, done in the background after the world is shown) |
| `js/textures.js` | The tiles of every ground, by season (painted at 32 pixels a cell when the world loads, at 64 for the nearest views in the background after), and the pictures of things lying on the ground and of the trees from above |
| `js/terrain.js` | Laying the ground (`TRN`): pieces 8 cells square, at 16, 32 or 64 pixels a cell by the zoom, each laid from the tiles through masks, shaded, and strewn with things; the nearest first, a few each frame. The whole world at a pixel a cell (the overview) stands in for pieces not yet laid, and is the map |
| `js/flora.js` | The trees, drawn each frame: their shade (swinging with the sun), and their crowns (swaying in the wind, turning with the year) |
| `js/env.js` | The clock, sun and light, seasons, wind, and weather: clear, overcast, rain, thunderstorm, mist and snow (sometimes a blizzard); what it leaves behind: wet ground, lying snow, ice on the lakes |
| `js/render.js` | Camera, the frame, the light of the hour with drifting cloud shadows, the light moving on the water, ice, rain striking the ground, falling and lying snow, mist |
| `js/audio.js` | All the sound |
| `js/main.js` | Boot, the main loop, the camera, input, the panel and the map |

## Where to build on it

- **Drawing your own things on the land:** `frameSurface` in `js/render.js` has a marked place after the trees' shadows and before their crowns (so whatever walks under the trees is under their leaves). Draw there in world coordinates through `setCam(ctx)` or `setEnt(ctx, x, y, angle, scale)`.
- **Reading the land:** `matAt(x, y)` gives the ground (`MAT.GRASS`, `MAT.FOREST`, `MAT.ROCK`...; names in `MAT_NAMES`), `waterAt(x, y)` the water (`WATER.SEA`, `WATER.LAKE`, `WATER.RIVER`), `heightAt(x, y)` the height (below 0 under the sea, about 1 at the highest peaks), and `passable(x, y)` whether something can walk there (not in deep water, nor through a trunk or a boulder; shallow water can be waded). The fields behind them are in `world`: `moist`, `wood`, `slope`, `flow` (how much land drains through a cell: the bigger, the bigger the river), `seaD` and `wetD` (how far from the sea, and from any water).
- **Finding things:** `eachIn(world.trees, x0, y0, x1, y1, k => ...)` visits the trees in a rectangle (and the same for `world.stones`). A good place for a village is open grass near a river and not too high; a good lair is in the rock and scree of the mountains, or deep in the woods.
- **Lights at night:** call `pushLight(x, y, radius, 'warm', strength)` each frame from your drawing in `frameSurface` (before the light pass) for a lamp or a fire.
- **Weather:** `setWeather('rain')` and `setSeason(2)` are what the panel buttons call; `env` holds everything about the sky at the moment, and `snowLies()` says whether any snow lies.
- **The land:** `LAND`, `MOUNTAINS`, `RIVER_T`, `LAKE_D` and `TREES` in `js/config.js`. `WS` is the size of the world; at 2048 it takes about four times as long to grow.
- **A new ground:** add a material to `MAT`, a painter to `PX` in `js/textures.js` (one function, from a point to a colour; it must tile, so use `tn`, `tf` and the shape helpers there), a rule to `classify`, and what lies about on it to `TRN.decals`.

## Speed

On a 4-core laptop, a piece of ground takes 2 to 5 milliseconds to lay at any zoom, and the page lays them in what each frame can spare, so new ground keeps up with the camera. Growing the world takes ten to fifteen seconds on the same laptop, most of it the land's noise, the flood that finds the lakes and rivers, and the textures of the ground.
