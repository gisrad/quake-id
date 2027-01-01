# Third-Party Notices & Data Attributions

The following third-party assets, seismic catalogs, and runtime map services are bundled or streamed by **Sentinel Seismik (`quake-id`)** under their respective licenses and terms:

- **Schibsted Grotesk Typeface** (`public/fonts/SchibstedGrotesk-wght.woff2`)
  Licensed under the SIL Open Font License, Version 1.1. See [public/fonts/OFL.txt](public/fonts/OFL.txt).

- **BMKG InaTEWS Real-Time & Felt Earthquake Data** (`data.bmkg.go.id`, `bmkg-content-inatews.storage.googleapis.com`)
  Public seismic bulletins (`autogempa`, `gempadirasakan`, `gempaterkini`) and SeisComP near-real-time event feeds (`live30event.xml`, `gempaQL.json`) published by Badan Meteorologi, Klimatologi, dan Geofisika (BMKG), Indonesia. Official tsunami early warnings remain solely under BMKG InaTEWS authority.

- **USGS ComCat Earthquake Catalog & Historical Replays** (`public/data/replays-quake.json`)
  Near-real-time and archival FDSN event feeds (`Palu 2018` and `Lombok 2018` sequences) provided by the U.S. Geological Survey (USGS) Earthquake Hazards Program as public domain scientific data.

- **Hypocenter Section Data** (`public/data/penampang/`)
  - Earthquakes and moment tensors: USGS `slab2` repository, `0921database/ALL_EQ_090821.csv` (USGS ComCat, ISC-GEM, Global CMT and USGS solutions, to 9 September 2021), plus USGS ComCat events appended to 1 January 2027 (`update:section`). USGS material is public domain. Please cite the Global CMT project for its solutions.
  - Slab depth and uncertainty: Slab2, February 2018 grids from the USGS `strec` repository. Hayes et al. (2018), *Science* 362, 58–61, [doi:10.1126/science.aat4723](https://doi.org/10.1126/science.aat4723).
  - Trenches and 10-arc-minute GEBCO topography: USGS `slab2` repository, `misc/`.
  - Coastline: Natural Earth 1:10m (public domain) via the `world-atlas` package.

- **Runtime Geospatial Services**
  - Vector basemap tiles: [OpenFreeMap](https://openfreemap.org/) / © OpenStreetMap contributors
  - Terrain elevation RGB tiles: AWS Terrain Tiles (Mapzen / Tilezen)
  - Satellite imagery reference layer: Esri World Imagery
