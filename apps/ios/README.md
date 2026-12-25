# VeriHealth app (front end)

Expo SDK 58 (React Native + Expo Router). One image in, one dashboard out:

- **Share sheet:** a screenshot shared from any app via **Scan with VeriHealth** (iOS share extension, `expo-share-intent`)
- **In app:** **Choose a screenshot** (photo library) or **Take a photo** (camera)
- **Dashboard:** import header, three check cards (FDA Approval Status, Manufacturer Complaints, Clinical Trials Quality), a detail screen per card with sources and limitations, and Educate Yourself links

There is no promoter card and no EHR/patient UI, by team decision.

## Run

```sh
npm install
npm run web          # browser preview at http://localhost:8081 (use a phone-sized window)
npm test             # Jest: display mapping, API client, screens, scan state
npm run typecheck
```

The share extension and camera need a native development build (not Expo Go):

```sh
npx expo run:ios     # generates ios/ and builds for the simulator; needs Xcode and several GB of disk
```

## Data

Run the API (`apps/api`) next to the preview:

```sh
cd ../api && npm run dev     # http://localhost:8787
npm run web                  # here, in a second terminal
```

The API reads the screenshot with Gemini, then OpenRouter, then Groq, falling back to the next
if one fails. It then fills the three cards from the team's engines:
- **FDA Approval Status:** Agent 03.
- **Manufacturer Complaints:** openFDA recalls.
- **Clinical Trials Quality:** Agent 01.

See `apps/api/README.md`. With no OCR keys, it returns sample text and the app labels it
**Sample data**.

The app finds the API through `.env.local` (git-ignored):

```sh
EXPO_PUBLIC_VERIHEALTH_API_URL=http://localhost:8787     # or the engines' real API
EXPO_PUBLIC_VERIHEALTH_DEMO_TOKEN=...                     # optional; the API checks VERIHEALTH_DEMO_TOKEN
```

Without `EXPO_PUBLIC_VERIHEALTH_API_URL`, the app shows built-in sample data instead. On a
physical iPhone, `localhost` is the phone itself. Start the API with `VERIHEALTH_API_HOST=0.0.0.0`
and use your Mac's LAN address.

`EXPO_PUBLIC_*` values are compiled into the app, so never put provider keys (Gemini, Groq, Exa,
Google Vision) here. They belong on the API server.

The response shape is `VeriHealthScan` in `src/lib/types.ts`, which extends the team contract in
`src/shared/contract.ts`. How each finding is shown is decided in `src/lib/present.ts`.

## What the app does to images

Before upload, every image is re-encoded as JPEG (this converts HEIC and drops EXIF/GPS metadata)
and capped at 2048 px on the long edge. Images stay on the device apart from that upload, and
nothing is stored.
