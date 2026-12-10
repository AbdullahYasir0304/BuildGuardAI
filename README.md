# BuildGuard AI

Floor plan compliance checking and construction risk assessment.

- `BuildGuardAI/` - Flutter app
- `backend/` - Node.js + TypeScript API using Google Gemini

## Run

Copy `.env.example` to `.env` and add your Gemini API key.

```sh
cd backend && npm install && npm run dev
```

```sh
cd BuildGuardAI && flutter pub get
flutter run --dart-define=API_BASE_URL=http://localhost:3000
```

On a USB-connected Android phone, first run `adb reverse tcp:3000 tcp:3000`.
Firebase is optional; see `BuildGuardAI/FIREBASE_SETUP.md`.
