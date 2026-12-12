# Organ Tuner

A tuner for pipe organs. It runs in the phone's browser and installs to the home screen on both Android and iPhone. Once installed it works offline.

## How to use it

1. **Calibrate.** Draw the 4′ Principal on its own and tap **Calibrate**. Play middle C up to the C above, one semitone at a time. Hold each note until its box turns green, which takes about 1.3 s. The app works out:
   - the organ's pitch (a′ in Hz, as measured on the day, so the temperature of the building is included)
   - each note's offset from equal temperament, so an unequal temperament is copied note for note.
   If you play tenor C up to middle C instead, the app notices and labels the notes to match.
2. **Tune.** Pick the footage of the rank you're working on (32′ to 1′, plus 10⅔′, 5⅓′, 3⅕′, 2⅔′, 1⅗′ and 1⅓′). Then play:
   - **Auto** works out which key you're holding.
   - **Lock** stays on one key. Use ‹ › to move a semitone and « » to move an octave. If the pipe is more than about half a semitone out, Lock tells you by how many semitones.
3. Reading the display:
   - The needle shows cents. Green means within ±1¢. Tap **±50¢** to zoom the scale to ±10¢.
   - The strobe bands drift right when the pipe is sharp and left when it's flat, and stand still when it's in tune.
   - The beats-per-second figure is the beat rate you'd hear against the reference pitch.

**Celestes and Angelicas.** Under the footage buttons, choose **Celeste** (tuned sharp) or **Angelica** (tuned flat), then set the beat rate with − and +. The target is the unison pitch plus or minus that many beats per second. The readout shows the beat rate you're actually getting against the unison, for example "3.20 beats/s sharp of unison (aim 3.5)". Switch back to **Unison** for normal ranks.

**Mutations** (10⅔′, 5⅓′, 3⅕′, 2⅔′, 1⅗′, 1⅓′) are tuned **pure** by default, meaning beatless against the unison of the same key. A pure 2⅔′ is 2.0¢ sharp of equal temperament and a pure 1⅗′ is 13.7¢ flat. If you prefer, Settings can switch mutations to **tempered**, so they're tuned to the tempered note they sound. For a mixture, choose the footage the rank speaks at on that key.

**Settings** lets you:
- switch between saved calibrations
- choose a temperament:
  - **Copy the 4′ Principal**, note for note, or
  - a named temperament: Equal, Vallotti, Young II, Werckmeister III, Kirnberger III, Kellner, 1/6-comma meantone, 1/4-comma meantone or Pythagorean.

  A named temperament takes only its overall pitch from the calibration: the best fit across the notes you played. Each entry also shows how far your 4′ is from it. The calibration results name the closest match.
- tune mutations pure or tempered
- choose note names (Helmholtz c′, middle C = C4, or middle C = C3)
- set microphone sensitivity.

## Files

| file | purpose |
| --- | --- |
| `pitch.js` | Pitch analysis. A McLeod autocorrelation finds the note. Then each harmonic's spectral peak is measured to sub-cent precision. |
| `temperaments.js` | Historical temperaments, built from how each fifth is tempered. |
| `app.js` | Calibration, the targets for each footage, and the UI. |
| `index.html`, `style.css` | Layout. |
| `sw.js`, `manifest.webmanifest`, icons | Offline use and installing to the home screen. |
| `test/` | `node test/pitch.test.js` runs synthetic pipe tests from 16 Hz to 8 kHz. `node test/temperaments.test.js` checks the temperaments against published tables. |

## Running it

The microphone only works over **https** (or on `localhost`). To try it on a PC:

```
python -m http.server 8000
```

Then open http://localhost:8000. To use it on a phone, host the folder on any https static host, such as GitHub Pages or Netlify. Open it in Chrome (Android) or Safari (iPhone), then choose **Add to Home Screen** or **Install app**.
