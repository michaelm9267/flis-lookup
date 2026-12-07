# FLIS Lookup

## 👉 **[Open the app: https://michaelm9267.github.io/flis-lookup/](https://michaelm9267.github.io/flis-lookup/)**

A free phone app for looking up National Stock Numbers (NSNs), part numbers, CAGE codes and item names.
It can scan barcodes and read printed labels.

- **Data:** DLA's public **PUB LOG** FLIS release, updated monthly.
- **Cost:** free. No account, subscription, API key or per-search charge.
- **Works offline** for anything already looked up on the phone.

| In the current data | Count |
|---|---|
| NSNs | 17,046,157 |
| Part numbers | 16,649,291 |
| CAGE companies | 4,158,374 |
| Item names | 614,176 |

---

## Contents

**For users**
1. [Getting started on your phone](#1-getting-started-on-your-phone)
2. [Searching](#2-searching)
3. [Scanning barcodes](#3-scanning-barcodes)
4. [Reading printed labels (OCR)](#4-reading-printed-labels-ocr)
5. [The item page explained](#5-the-item-page-explained)
6. [History, saved items and offline use](#6-history-saved-items-and-offline-use)
7. [How current the data is](#7-how-current-the-data-is)
8. [What's not included](#8-whats-not-included)
9. [Privacy](#9-privacy)
10. [Troubleshooting](#10-troubleshooting)

**For whoever maintains the app**

11. [Updating the data each month](#11-updating-the-data-each-month)
12. [First-time setup on a new computer](#12-first-time-setup-on-a-new-computer)
13. [How it works](#13-how-it-works)
14. [Commands](#14-commands)
15. [Files](#15-files)
16. [Licenses](#16-licenses)

> Check with your S6/G6 before using this on government devices or networks. The data is public, but local policy decides which apps may be used.

---

# For users

## 1. Getting started on your phone

1. **Open the link** on your phone: **https://michaelm9267.github.io/flis-lookup/**
2. **Add it to your home screen** so it opens like a normal app, full screen and offline-ready:
   - **iPhone:** in **Safari**, tap Share (□↑), then **Add to Home Screen**.
   - **Android:** in **Chrome**, tap the ⋮ menu, then **Install app** (or **Add to Home screen**).
3. **Allow the camera** the first time you tap **Scan / Photo**.

There's nothing to sign in to.

## 2. Searching

Type in the search box, then tap **Search** or the keyboard's search key. In **Auto** mode, which is the default, the app works out what you typed:

| You type | It searches for | Example |
|---|---|---|
| 13 digits, with or without dashes | NSN | `5980-01-178-0898` or `5980011780898` |
| 9 digits | NIIN (the last 9 digits of an NSN) | `011780898`, `01-178-0898` |
| Words | Item names | `light emitting diode`, `washer` |
| 5 letters and digits | Part number **and** CAGE code | `0XP11` |
| Anything else | Part number | `MS35338-44`, `AN960-10` |

To force one kind of search, tap a button above the box: **NSN / NIIN**, **Part #**, **CAGE** or **Item name**.

### Suggestions as you type

A list appears under the box while you type. Tap a suggestion to open it.

| You've typed | You see |
|---|---|
| 4+ digits of a NIIN, e.g. `0117808` | Matching NSNs with item names |
| An FSC plus 6+ NIIN digits, e.g. `5980-01-178-0` | Matching NSNs in that FSC |
| 3+ characters of a part number with a digit, e.g. `MS35338-4` | Matching part numbers with CAGE and NIIN |
| A 5-character code | The CAGE company, if it exists |
| 3+ letters, e.g. `lubricating oil` | Matching item names and how many NSNs each has |

**The first item-name suggestion downloads a 3.4 MB name list.** The phone keeps it, so later name searches are instant and work offline.

### Part numbers

- **Punctuation doesn't matter:** `MS35338-44`, `MS3533844` and `ms35338 44` all find the same part.
- **Partial part numbers work:** if there's no exact match, the app lists part numbers that **start with** what you typed (3 characters or more).
- **One part number, many NSNs:** you get one row for each NSN and manufacturer (CAGE). Tap a row to open that NSN.

### Item names

- **Words match the start of words in the name, in any order:** `cap screw` finds `SCREW,CAP,HEXAGON HEAD`.
- **Results are listed by how many NSNs they have.** Pick a name to see all its NSNs, 50 per page.
- **To narrow by FSC,** tap **Item name** mode, then type a 4-digit FSC in the **FSC filter** box that appears.

### CAGE codes

A CAGE search shows the company name, address and status. Tap any CAGE code on an item page to get here.
The app can't list every NSN for a CAGE code.

## 3. Scanning barcodes

Tap **Scan / Photo** and aim at the barcode. Keep it inside the white box. The app beeps, vibrates and opens the result.

- **Barcodes it reads:**
  - 1D: Code 39 (standard NSN labels), Code 128, Code 93, Codabar, ITF, EAN/UPC
  - 2D: Data Matrix (IUID plates), PDF417 (MIL-STD-129 shipping labels), QR, Aztec
- **What it understands:**
  - **A plain NSN or NIIN** opens the item.
  - **MIL-STD-129 / ISO 15434 data** (`17V` = CAGE, `1P` = part number) searches the part number under that CAGE. If nothing matches, it searches the part number under every CAGE.
  - **IUID data** (`MFR`/`CAG`, `PNO`, `SER`) works the same way. The serial number is shown but not searched.
- **Controls:** ✕ closes the scanner. ⚡ is the flashlight and **1× / 2×** is zoom, on phones that support them.
- **Tips:**
  - Fill the box with the barcode, and keep it flat and in focus.
  - Only the barcode inside the box is read, so busy labels with several barcodes are fine.

## 4. Reading printed labels (OCR)

For labels with no barcode, or a barcode that won't scan, the app can read the printed text.

- **Read text** (in the scanner) reads the label currently on screen.
- **Photo** (in the scanner) takes a picture. If it has no barcode, the app reads its text instead.

What happens next:
1. **It reads the text,** on the phone itself.
2. **It picks out:**
   - NSNs and NIINs, even with common misreads (`O` for `0`, `l` for `1`, `S` for `5`, `B` for `8`)
   - part numbers after `P/N`, `PN`, `PART NO`, `MFR P/N`, `REF NO` or `MODEL`
   - CAGE codes after `CAGE`, `MFR`, `FSCM` or `CAG`
   - other code-like words that might be part numbers (it ignores lot, quantity, serial, date and contract numbers)
3. **It checks every candidate against PUB LOG** and only offers ones that exist. If it finds exactly one NSN, it opens straight away.
4. **It shows all the text it read.** Tap a line to put it in the search box.

**The first use downloads about 4 MB** for the text reader, then it works offline. Reading takes a few seconds on most phones.

**For better results:**
- Fill the screen with the label.
- Hold the label flat and use good light.
- Avoid glare (tilt plastic bags slightly).
- Worn, curved or handwritten labels may not read well.

## 5. The item page explained

The top of the page shows the **NSN**, the **item name**, and:

| Box | What it is |
|---|---|
| **Price** | Unit price in PUB LOG. "Varies by service" means services list different prices; see *Management by service*. |
| **Unit of issue** | How the item is issued, e.g. EA (each), BX (box), CN (can). |
| **CIIC** | Controlled Inventory Item Code. **U** = unclassified. Other codes mean controlled or sensitive, so check handling rules. |
| **Part number** | The main manufacturer part number and its CAGE code. Tap **+N more** for the rest. |

Notices you may see:
- **"This NIIN was cancelled. Replaced by …"**: tap the replacement NIIN to open it.
- **"Hazardous material indicator …"**: the item is or may contain hazardous material. Check handling and storage rules.

Tap a section to open it:

| Section | Contents |
|---|---|
| **Part numbers & manufacturers** | Up to 40 part numbers, with CAGE codes, RNCC and RNVC. Tap a CAGE code to see the company. |
| **Management by service** | Each service or agency (MOE code) with its price, unit of issue, AAC and source of supply. |
| **Supply & item codes** | Source of supply, AAC, shelf life, DEMIL, hazmat (HMIC), precious metals (PMIC), criticality, ESD/EMI, Schedule B, date assigned. |
| **Phrases** | Management phrases, such as "SUBSTITUTE FOR …" or references to technical orders. |

Buttons: **⧉** copies the NSN, and **☆ Save** adds the item to your Saved list.

### Common codes

These are short definitions. DLA's PUB LOG documentation has the full code tables.

| Code | Meaning |
|---|---|
| **AAC** | Acquisition Advice Code: how the item is obtained, e.g. stocked, centrally procured, not stocked, or insurance item |
| **SOS** | Source of Supply: the activity that manages and ships the item (e.g. `SMS` = DLA) |
| **SLC** | Shelf-Life Code: `0` = not shelf-life limited |
| **MOE** | Major Organizational Entity: the service or agency a management record belongs to (e.g. `DA` Army, `DN` Navy, `DF` Air Force, `DM` Marine Corps, `DS` DLA) |
| **RNCC / RNVC** | Reference Number Category / Variation Code: how a part number relates to the item. RNVC `2` means the part number identifies it exactly. |
| **DEMIL** | Demilitarization code: `A` = no DEMIL required. Other letters have specific disposal rules. |
| **HMIC** | Hazardous Material Indicator Code: `N` = not hazardous, `Y` = hazardous with an SDS. Other codes mean it may contain hazardous material. |
| **PMIC** | Precious Metals Indicator Code |
| **CIIC** | Controlled Inventory Item Code (see above) |

## 6. History, saved items and offline use

- **History:** your last 100 searches. Tap one to run it again, or tap **Clear** to empty it.
- **Saved:** items you saved with ☆ Save.
- **Offline:**
  - The app opens and scans without a connection.
  - Any item, part number or name list you've already looked up still works offline.
  - New lookups need a connection, because each downloads a small piece of the data (about 20–40 KB).

History and saved items are kept only on your phone. Clearing your browser data removes them.

## 7. How current the data is

The bar at the top of the app shows which month's PUB LOG release it's using. DLA publishes a new release on the **first business day of each month**.

- 🟢 **Green bar** ("December 2026 release"): the data is current.
- 🟠 **Orange bar** ("a newer monthly release is out"): DLA has posted newer data that hasn't been loaded yet. Results still work, but prices and status may be a month old. Tap the bar for details, and let whoever maintains the app know.

**About** shows the exact counts and import date.

## 8. What's not included

- **Left out of PUB LOG by DLA:** proprietary, service-unique and NATO-restricted data.
- **Left out of this app to fit GitHub Pages' 1 GB limit:**
  - item characteristics (technical specifications)
  - freight and packaging data
  - standardization data
  - history tables
- **CAGE pages** show company details, but not a list of every NSN for that CAGE.

For anything missing, use FED LOG, WebFLIS (CAC required), or your supply channels.

## 9. Privacy

- **No accounts, ads or tracking.**
- **Searches are looked up on the phone.** The app downloads small pieces of public data and searches them on the phone itself. What you typed is never sent anywhere; the host only sees which data file was downloaded.
- **Photos never leave the phone.** That applies to barcode scans and to label text, which is read on the device.
- **History and saved items** are stored only on your phone.
- **GitHub sees requests.** The app is hosted on GitHub Pages, which, like any website host, receives standard request information such as IP addresses. See GitHub's privacy statement.
- **Anyone with the link can open the app.** It's public, because free GitHub Pages requires a public repository.

## 10. Troubleshooting

| Problem | Try this |
|---|---|
| **The camera won't start** | Allow camera access: iPhone **Settings → Safari → Camera**, or Android Chrome **site settings → Camera**. You can also use **Photo** in the scanner. |
| **"You're offline, and this part of the data isn't saved on this phone yet"** | That item hasn't been viewed on this phone before. Reconnect and search again. |
| **A barcode won't scan** | Move closer, use the flashlight, try 2× zoom, or use **Photo**, which can fall back to reading the text. |
| **Read text finds nothing** | Get closer, hold the label flat, avoid glare, use better light. Or tap a line from *Text read from the photo*. |
| **An NSN shows "No record"** | It isn't in this month's PUB LOG. It may be restricted, or newer than the data; check the date in the top bar. |
| **The app looks out of date after an update** | Close the app completely and reopen it. |
| **The bar at the top is orange** | The data needs its monthly update. See [section 7](#7-how-current-the-data-is). |

---

# For whoever maintains the app

## 11. Updating the data each month

**When:** any time after the 1st of each month, ideally in the first week. The app's top bar turns orange from the 2nd of the following month as a reminder.

**Reminder to copy into your calendar:**
> **FLIS Lookup data update, monthly on the 2nd**
> 1. Download Management, Identification, Reference and CAGE from https://www.dla.mil/Information-Operations/FLIS-Data-Electronic-Reading-Room/ into Downloads.
> 2. `cd ~/Documents/Coding/Projects/flis-lookup && npm run monthly`

### Step 1: download four zips (by hand)

Download these from DLA's **[FLIS Data Electronic Reading Room](https://www.dla.mil/Information-Operations/FLIS-Data-Electronic-Reading-Room/)** into **Downloads**. No CAC or subscription is needed.

| Zip | Contains | Used for |
|---|---|---|
| **Management** | `V_FLIS_MANAGEMENT`, `V_FLIS_PHRASE`, the `V_MGMT_*` service tables | Price, unit of issue, CIIC, SOS, AAC, phrases |
| **Identification** | `P_FLIS_NSN`, `V_FLIS_IDENTIFICATION`, `V_FLIS_CANCELLED_NIIN` and others | Item names, FSC, DEMIL/HMIC codes, replaced NIINs |
| **Reference** | `V_FLIS_PART` | Part numbers and manufacturers |
| **CAGE** | `P_CAGE`, `V_CAGE_ADDRESS` | Company names and addresses |

DLA's site refuses automated downloads, so this step can't be scripted.
Don't use the **PUB LOG DVD/installer** download: its `.TAB` files are encrypted for DLA's Windows program.

### Step 2: run one command

```sh
cd ~/Documents/Coding/Projects/flis-lookup
npm run monthly
```

It takes about 30 minutes, mostly waiting. It:
1. **Finds the newest of each zip in Downloads.** Already-unzipped folders work too.
2. **Imports them** into a temporary working database, `data/flis.db`, about 9 GB. Tables the app doesn't use are skipped.
3. **Builds the website** into `site/`.
4. **Checks the build,** and stops **without publishing** if:
   - a zip is missing
   - the zips are older than the last update (the same files as last time)
   - any count is zero, or items, part numbers, CAGE codes or names dropped more than 10% compared with the live site (usually an incomplete download)
5. **Publishes** to GitHub Pages.
6. **Deletes the 9 GB working database.**

Options:
- `npm run monthly -- --check` only shows which downloads it would use.
- `npm run monthly -- --force` skips the safety checks.
- `npm run monthly -- /some/other/folder` looks for the zips in another folder.

After publishing, phones get the new data the next time they open the app. You can delete the downloaded zips.

### Doing the steps by hand

```sh
npm run import -- ~/Downloads/MANAGEMENT.zip ~/Downloads/IDENTIFICATION.zip ~/Downloads/REFERENCE.zip ~/Downloads/CAGE.zip
npm run build       # about 20 minutes for the full data
npm start           # optional: try it at http://localhost:8787
npm run publish
```

The importer accepts zips, folders of CSV files, or individual CSV files, in any mix. Set `IMPORT_SKIP=STANDARDIZATION,HELP,COLLOQUIAL_NAME` to skip tables the app doesn't use.

### Changing only the app

Edit the files in `app/`, then:
```sh
rsync -a --exclude d app/ site/    # copy the app into the built site
npm run publish
```
`publish` uploads only files that changed, so an app-only update sends a few hundred KB, not the whole data set.

## 12. First-time setup on a new computer

1. **Install Node.js 22.13 or later** (free, nodejs.org). Nothing else needs installing; there are no npm dependencies.
2. **Get this folder** onto the computer.
3. **Make sure you can push to GitHub over SSH:**
   ```sh
   ssh -T git@github.com     # should say "Hi michaelm9267! ..."
   ```
   If not, follow GitHub's guide to adding an SSH key: https://docs.github.com/en/authentication/connecting-to-github-with-ssh
4. **Create `.env`** from the example and set the repository:
   ```sh
   cp .env.example .env
   # GITHUB_REPO=git@github.com:michaelm9267/flis-lookup.git
   ```
5. **Run the monthly update** ([section 11](#11-updating-the-data-each-month)).
6. **The first time only, turn on Pages:** on github.com, open the repository, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then **gh-pages** and **/ (root)**, and save.

The repository must be **public** for free GitHub Pages.

## 13. How it works

```
 DLA PUB LOG CSV zips ──► import.js ──► data/flis.db ──► build-site.js ──► site/ ──► publish.js ──► GitHub Pages
   (manual download)       (local)      (temporary,      (static files)              (gh-pages      (phones load
                                         ~9 GB)                                       branch)        small pieces)
```

**There's no server or database online.** The site is plain static files:

- **Splitting:** the FLIS data is split into about 29,000 small gzip-compressed files of 20–40 KB each, sorted by key:

  | Folder | Contents |
  |---|---|
  | `d/<build>/i/` | Items by NIIN: name, FSC, price, UI, CIIC, codes, up to 40 part numbers, per-service management, phrases, replacements |
  | `d/<build>/p/` | Part numbers, sorted with punctuation removed |
  | `d/<build>/c/` | CAGE companies |
  | `d/<build>/n/` and `names.gz` | Item name → NSNs, and the list of all item names |
  | `d/manifest.json` | The release date, counts, and the first key in each file |

- **Finding data:** the app loads `manifest.json`, binary-searches it for the right file, downloads and unpacks just that file, and finds the line. A lookup usually costs one download of 20–40 KB.
- **Fresh data each month:** each build gets its own folder name (`<build>`). Phones can cache data files forever without mixing two months, and the service worker clears old months' files when a new build appears.
- **Offline support:** the service worker caches the app itself (refreshed whenever online) and every data file once viewed.
- **Barcodes:** ZXing-C++ compiled to WebAssembly, served with the app.
- **OCR:** Tesseract.js (WebAssembly), served with the app and loaded only when first used.
- **Size:** about 750 MB per build, under GitHub Pages' 1 GB site limit. `build-site.js` warns if a build gets close.
- **Publishing:** `publish.js` force-pushes the site as a single commit to `gh-pages`, so the repository doesn't grow every month. It first fetches the list of files already published (names only, not contents), so unchanged files aren't uploaded again.

## 14. Commands

| Command | What it does |
|---|---|
| `npm run monthly` | The whole monthly update: find zips, import, build, check, publish, clean up |
| `npm run import -- <zips/folders/CSVs>` | Load PUB LOG files into `data/flis.db` |
| `npm run build` | Turn `data/flis.db` into the static site in `site/` |
| `npm start` (or `npm run preview`) | Serve `site/` at http://localhost:8787. The live camera needs https, so use **Photo** locally. |
| `npm run publish` | Push `site/` (and this README) to the `gh-pages` branch |

Environment settings (in `.env` or the shell):

| Setting | Used by | Meaning |
|---|---|---|
| `GITHUB_REPO` | publish, monthly | Where to publish, e.g. `git@github.com:michaelm9267/flis-lookup.git` |
| `PORT` | start/preview | Local preview port (default 8787) |
| `IMPORT_SKIP` | import | Comma-separated table names to skip |
| `DB_PATH`, `SITE_DIR`, `CHUNK_KB` | import, build, preview, publish | For testing: another database or site folder, or a different chunk size |

## 15. Files

| Path | Purpose |
|---|---|
| `import.js` | Loads PUB LOG CSV zips, folders or files into `data/flis.db` (SQLite built into Node) |
| `build-site.js` | Builds `site/` from `data/flis.db`: copies the app and writes the data files |
| `monthly.js` | Runs the monthly update from start to finish, with safety checks |
| `publish.js` | Publishes `site/` to GitHub Pages |
| `preview.js` | Serves `site/` on this computer |
| `app/index.html`, `app/style.css`, `app/app.js` | The phone app: search, suggestions, item pages, history, saved items, update reminder |
| `app/scanner.js` | Camera barcode scanner, and parsing of MIL-STD-129 / IUID data |
| `app/ocr.js` | Reads printed labels and picks out NSNs, part numbers and CAGE codes |
| `app/sw.js` | Service worker for offline use |
| `app/manifest.webmanifest`, `app/icon.svg` | Home-screen install |
| `app/vendor/` | ZXing barcode decoder and Tesseract text reader |
| `data/` | Temporary working database (not published, deleted after `monthly`) |
| `site/` | The built website (generated; don't edit by hand) |
| `.env` | Local settings (not published) |

## 16. Licenses

- **Data:** DLA PUB LOG, public FLIS data released by the Defense Logistics Agency.
- **ZXing barcode decoder:** zxing-wasm (MIT), ZXing-C++ (Apache-2.0)
- **Text reader:** Tesseract.js and Tesseract.js-core (Apache-2.0); English model from `@tesseract.js-data/eng` (MIT)

This app isn't affiliated with or endorsed by the Defense Logistics Agency or the Department of Defense.
