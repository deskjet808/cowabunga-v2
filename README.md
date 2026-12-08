> **Preview of Cowabunga v2.** The live app is [deskjet808.github.io/surf-forecast](https://deskjet808.github.io/surf-forecast/). This copy reads live wind and beach safety from there.

# Cowabunga

A longboard surf forecast for every break from Caloundra to Hells Gates, Noosa. Opens on one answer (Go, Maybe or Skip, and where), then shows the facts behind every spot so you can judge for yourself.

**Open the app: [deskjet808.github.io/surf-forecast](https://deskjet808.github.io/surf-forecast/)**

## Screens
- **Today**: pick a day and Dawn, Midday or Arvo. Verdict, first light, tide, buoy and live wind, then your spots. Tap a spot for its five factors (Swell, Size, Wind, Period, Tide) with the actual numbers and a plain sentence on what is holding it back.
- **Spot page**: hour by hour for one spot, beach safety, spot guide, surf cams.
- **Outlook**: best spot each day. Days 1 to 7 are firm, the rest are a trend.
- **Settings**: your limits (flat, sweet spot, too big, onshore wind, tide), metres or feet, which spots to show, and the status of every data source.

## Files
- `config.js`: spot settings and rating rules. A spot with `mine: true` appears in the app. Other regions stay in the file because the accuracy tools read them.
- `engine.js`: the rating maths. No page code, so it is tested in Node.
- `data.js`: fetching, caching, the hour-by-hour model.
- `app.js`, `styles.css`, `index.html`: the screens.
- `tests/engine.test.js`: run with `node --test tests/engine.test.js` (also runs on every push).
- `tools/`, `data/`, `.github/workflows/`: live wind, beach safety and the accuracy checks, unchanged.

## Deploying
No version number to bump: the service worker fetches the newest files first and only falls back to its saved copy on weak signal.

## Data (free, no keys)
Open-Meteo Marine and Forecast, Maritime Safety Queensland tides, Queensland Government wave buoys, Bureau of Meteorology wind, Surf Life Saving Beachsafe.
