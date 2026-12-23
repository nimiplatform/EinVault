# EinVault — Local-First Pet Health & Care Tracker

EinVault is a private, local-first desktop app powered by upstream EinVault (`v1.18.0`, SvelteKit + Drizzle ORM + `better-sqlite3`) for tracking your animal companions' health events, vaccinations, medications, weight history, supplies, reminders, daily care logs, journals, documents, and sitter sheets entirely on your own computer.

## First steps

1. Launch EinVault — an embedded local EinVault server initializes and migrates your private SQLite database on `127.0.0.1` automatically.
2. On first launch, create your local EinVault admin account on the setup screen (stored only in your local SQLite database; no external cloud account is created).
3. Add one or more companions, then record vaccinations, vet visits, medications, doses, weights, reminders, daily activities, notes, and uploaded pet photos or veterinary PDFs.
4. Click the floating **Pet Care Copilot** button in the bottom-right corner (or press `Alt+E`) whenever you want Nimi AI to summarize health timelines, review upcoming vaccination/medication schedules, or draft vet-visit prep notes from your live local SQLite records.

## AI features and Nimi setup

- **Pet Care Copilot (`assistant`, required for AI generation):** Opens on demand via the floating button or `Alt+E`. Reads live pets, vaccinations, vet visits, incidents, medications, weights, reminders, and care logs directly from EinVault's SQLite database and streams grounded summaries using your configured Nimi text model.
- **Cross-App Integration (`io.github.nimiplatform.einvault.pets.v1`):** Exposes read-only live SQLite queries (`pets.list` and `pets.upcoming_care`) to other authorized Nimi apps when granted in Nimi Home.
- Using EinVault's pet tracking, health records, reminders, and document vault works offline without connecting Nimi AI. Clicking **Generate** while disconnected opens Nimi Center so you can connect your Nimi Runtime or choose a text model.

## Data and privacy

- EinVault stores records in `einvault-data/` in your Nimi desktop profile. Notes marked for sharing are visible to assigned caretakers. If you configure email or push notifications, the notification service receives the alerts you enable.
  - `einvault-data/einvault.db` (plus SQLite WAL files): companions, local user accounts/sessions, health events, medications, weights, reminders, supplies, notes, journals, and daily logs.
  - `einvault-data/uploads/` and `einvault-data/documents/`: uploaded pet avatars, journal/note media, and veterinary documents.
- No telemetry or external cloud sync is enabled by default. When you click **Generate**, your selected model receives your prompt and care records for the selected pet or all active pets. This includes free-text notes. Check them for personal details before using a cloud model. The app omits the dedicated vet and emergency contact fields.

## Limitations and disclaimer

- **Informational only — not veterinary diagnosis or medical advice:** Pet Care Copilot summarizes and organizes your recorded pet data for personal preparation only. It cannot diagnose illness, prescribe treatments, or replace a licensed veterinarian. Always consult a licensed veterinarian for clinical or emergency decisions.
- Back up your `einvault-data/` directory periodically if you want an off-device copy of your SQLite database and uploaded pet photos/documents.

## Help and source

- Upstream project: https://github.com/davefatkin/EinVault (MIT)
- Nimi adaptation & issue tracker: https://github.com/nimiplatform/EinVault/issues
