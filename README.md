# ATEL Website

Advanced Thermal Energy Laboratory (Kongju National University) static site.
No dependencies — only Node.js (v18+).

## Edit content
All content lives in `data/*.json` (bilingual fields use `{ "ko": "...", "en": "..." }`).

| File | Content |
|---|---|
| `site.json` | Lab name, affiliation, email, menu |
| `research.json` | Research topics |
| `people.json` | PI profile, members, alumni |
| `publications.json` | Journal papers and conference talks |
| `patents.json`, `projects.json`, `awards.json`, `lectures.json`, `news.json` | Self-explanatory |

## Build / preview
```
node build.js      # writes dist/
node serve.js      # http://localhost:8080 (run build first)
```

## Deploy (GitHub Pages)
1. Push this folder to a GitHub repository (default branch `main`).
2. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml` and publishes `dist/`.

All links are relative, so the site works at `https://<user>.github.io/<repo>/` as well as on a custom domain.
