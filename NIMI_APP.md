# EinVault — Local-First Pet Health Passport

EinVault keeps your animal companions' vaccines, medications, weight history, supplies, reminders, daily mood logs, and printable sitter handoff cards organized offline on your own device.

## First steps

1. Open EinVault directly — no account or sign-in is required for offline pet tracking.
2. Explore the pre-seeded sample companions (**Ein**, **Edward**, and **Julia**) or click **Add Pet** in the sidebar to create your own pet's profile.
3. Log a weight measurement, vaccine, medication dose, or daily activity in one tap, or open **Sitter Sheet & Notes** to print a caretaker handoff card.
4. Open **AI Care Assistant** whenever you want Nimi AI to draft a printable **Pet Sitter Handoff Card**, a **Vet Visit Prep Summary**, or a **Care & Wellness Checklist** grounded in the active pet's real records.

## AI features and Nimi setup

- **Pet Care Assistant (`care`, required for AI drafting):** Generates streaming handoff cards, vet visit briefings, and checklists using your configured Nimi text model, with one-click saving into caretaker notes or reminders.
- **Vet Record Scanner (`ocr`, optional):** Extracts text from uploaded vaccine certificate or vet invoice images (PNG, JPEG, WebP, GIF) if you configure a document OCR model in Nimi Center. Leaving OCR unconfigured never blocks any other feature.
- Clicking an AI action while disconnected opens Nimi Center so you can connect your Nimi Runtime or select a model.

## Data and privacy

- All pet profiles, health events, weight logs, medications, supplies, reminders, journal entries, and notes are stored locally in your browser storage (`localStorage`).
- Use **Export JSON** and **Import JSON** in the sidebar footer to back up or transfer your pet vault at any time.
- Pet details are sent to your selected Nimi AI model only when you explicitly click **Generate** or scan an image inside the AI Care Assistant.

## Limitations and disclaimer

- EinVault is a personal record-keeping and preparation tool and does not provide veterinary diagnosis or medical advice. Always consult a licensed veterinarian for clinical decisions.
- Browser-local storage is tied to the current app profile on your device; export a JSON backup regularly to keep a portable copy.

## Help and source

- Upstream project: https://github.com/davefatkin/EinVault
- Nimi adaptation & issue tracker: https://github.com/nimiplatform/EinVault/issues
