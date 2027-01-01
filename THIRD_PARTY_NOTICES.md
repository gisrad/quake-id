# Third-Party Notices & Data Attributions

The following third-party assets, seismic catalogs, vector layers, scientific references, and runtime map services are bundled or streamed by **Sentinel Seismik (`quake-id`)** under their respective licenses and terms:

- **Self-Hosted Typefaces** (`public/fonts/`)
  - **Newsreader** (`Newsreader-wght.woff2`), **Schibsted Grotesk** (`SchibstedGrotesk-wght.woff2`), and **IBM Plex Mono** (`IBMPlexMono-400.woff2`, `IBMPlexMono-500.woff2`) — licensed under the SIL Open Font License, Version 1.1. See [public/fonts/OFL.txt](public/fonts/OFL.txt).

- **BMKG InaTEWS Real-Time & Felt Earthquake Data** (`data.bmkg.go.id`, `bmkg-content-inatews.storage.googleapis.com`)
  Public seismic bulletins (`autogempa`, `gempadirasakan`, `gempaterkini`) and SeisComP near-real-time event feeds (`live30event.xml`, `gempaQL.json`) published by Badan Meteorologi, Klimatologi, dan Geofisika (BMKG), Indonesia. Official earthquake and tsunami warnings remain solely under BMKG InaTEWS authority (`https://inatews.bmkg.go.id/`).

- **USGS ComCat Earthquake Catalog, Moment Tensors, PAGER & Historical Replays** (`public/data/replays-quake.json`)
  Near-real-time and archival FDSN event feeds (`Palu 2018` and `Lombok 2018` sequences), moment-tensor/focal-mechanism products, and informational PAGER alert levels provided by the U.S. Geological Survey (USGS) Earthquake Hazards Program as public domain scientific data.

- **EMSC / SeismicPortal** (`wss://www.seismicportal.eu/standing_order/websocket`, `https://www.seismicportal.eu/fdsnws/event/1/query`)
  Optional client-side real-time WebSocket event notifications and unverified crowdsourced felt-report counts provided by the European-Mediterranean Seismological Centre (EMSC).

- **GEM Global Active Faults Database (GAF-DB)** (`public/data/gem-faults-id.geojson`)
  Clipped and simplified active fault traces for Indonesia and Southeast Asia (`410` features). Licensed under **CC-BY-SA 4.0** by the Global Earthquake Model (GEM) Foundation (`https://github.com/GEMScienceTools/gem-global-active-faults`).

- **PB2002 Tectonic Plate Boundaries** (`public/data/pb2002-id.geojson`)
  Clipped plate boundary traces (`45` features) derived from Bird (2003) via `fraxen/tectonicplates` (`https://github.com/fraxen/tectonicplates`), licensed under **ODC-By**.

- **Hypocenter Section Data** (`public/data/penampang/`)
  - Earthquakes and moment tensors: USGS `slab2` repository (`0921database/ALL_EQ_090821.csv`: USGS ComCat, ISC-GEM, Global CMT, and USGS solutions) plus USGS ComCat events updated through 1 January 2027 (`npm run update:section`). Please cite the Global CMT project for its solutions.
  - Slab depth and uncertainty: Slab2 (Hayes et al., 2018, *Science* 362, 58–61, [doi:10.1126/science.aat4723](https://doi.org/10.1126/science.aat4723)).
  - Trenches and 10-arc-minute GEBCO topography: USGS `slab2` repository (`misc/`).
  - Coastline: Natural Earth 1:10m (public domain) via `world-atlas`.

- **Scientific Method References**
  - Gutenberg-Richter `b`-value (Maximum Likelihood): Aki (1965), Utsu (1965), and Shi & Bolt (1982) standard error.
  - Aftershock decay (Omori-Utsu law): Utsu, T., Ogata, Y., & Matsu'ura, R. S. (1995), *Journal of Physics of the Earth*, 43(1), 1–33, [doi:10.4294/jpe1952.43.1](https://doi.org/10.4294/jpe1952.43.1).
  - GMICE conversion: Worden, C. B., Gerstenberger, M. C., Rhoades, D. A., & Wald, D. J. (2012), *BSSA*, 102(1), 204–221, [doi:10.1785/0120110156](https://doi.org/10.1785/0120110156).

- **Runtime Geospatial Services**
  - Dual-theme canvas basemaps: Esri `World_Dark_Gray_Base/Reference` and `World_Light_Gray_Base/Reference` (with `/api/tiles/*` edge proxy failover)
  - Satellite imagery reference layer: Esri World Imagery
  - Terrain elevation RGB tiles: AWS Terrain Tiles (Mapzen / Tilezen)
