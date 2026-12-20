# Digit reader training (offline receipt scanner)

The app reads receipt numbers with a small MLP (`src/services/digitOcr/digitNetWeights.ts`, int8, ~100 KB).
Nothing here runs in the app; these scripts only rebuild the weights.

1. Fonts: `npm i` a set of open-licence Persian/Latin fonts into `/tmp/fonts` (vazirmatn, @fontsource/noto-*, vazir-font, sahel-font, ...)
   and list the files that contain U+06F0-06F9 / 0-9 in `/tmp/fonts/fonts.json` (`{"fa": [...], "lat": [...]}`).
2. `python3 gen_data.py 16000 21 /tmp/digit/data_train train` and `python3 gen_data.py 2500 22 /tmp/digit/data_val val`
   (synthetic number rows: many fonts, blur, JPEG, low resolution, thermal-dot, night mode; validation fonts are unseen).
3. `npx tsx extract_features.ts /tmp/digit/data_train /tmp/digit/train` (same for val) — uses the app's own `glyphs.ts`,
   so training features always match what the app computes.
4. `python3 train.py` then `python3 export_weights.py` (rewrites `digitNetWeights.ts`).

Receipt photos are never part of the training data or of this repository.
