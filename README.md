# KangleiWatch

**Clean Today. Monitor Tomorrow.** A community-driven environmental monitoring MVP for Manipur, India.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). No API keys or paid services are required. Demo records persist in the current browser using local storage; offline drafts and queued reports use IndexedDB where available. Use **Reset demo data** from the app menu to restore the sample workspace.

## Included workflows

- Submit dumping reports with location, optional contact details, and photographs.
- Review, approve, reject, or request more information for reports.
- Schedule and complete clean-ups; completion creates Day 7, 14, and 30 inspections.
- Record follow-up inspections and flag a site as re-dumped.
- Prepare an evidence packet from stored site history and print it or save it as PDF.
- Browse the volunteer directory, a simulated WhatsApp reporting conversation, and a clearly labelled Sentinel-2 information view.

The map uses OpenStreetMap tiles when online. Seed locations are illustrative demonstrations, not live observations. The WhatsApp and satellite integrations are prototypes, not connected services. **Generate evidence packet** downloads a PDF containing the stored timeline and photographs; **Print again** opens a printable copy.

## GitHub Pages

The `Deploy to GitHub Pages` workflow publishes a static export from `main` to [the project site](https://basnta-pukh.github.io/KangLei-Watch/) after it is merged and the workflow completes. If deployment is not enabled for the repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The static site keeps demo data in each visitor's browser; no server or shared database is included.

## Data and deployment boundary

This credential-free demonstration stores its data in the browser on one device; it is not a shared production database or an authenticated multi-user service. Uploaded images and local demo records remain in that browser. For a multi-user deployment, configure Supabase using the schema and row-level-security foundation in `supabase/migrations/001_initial_schema.sql`, then connect authenticated server-side APIs and private photo storage. Never put a Supabase service-role key in client code. Reporter contact details must remain access-controlled, and photos should be reviewed for faces and number plates before public sharing.

The application prepares evidence for submission to the Imphal Municipal Corporation (IMC); it does not issue fines or determine enforcement action.
