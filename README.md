# ALCOR

![ALCOR homepage screenshot](https://raw.githubusercontent.com/SachinRamasamy-cloud/pro-portfolio/55538c7c151e1db8a1f8b73c2d33e2ce286e2c33/public/projects/alcor-home.webp)

**ALCOR** combines anime and manga discovery, a private library and exact episode/chapter history with an adaptive recommendation engine that learns individual taste through explicit ratings and reviewed narrative attributes. It does not host video or manga chapters.

[Documentation](docs/README.md) · [Adaptive engine](ADAPTIVE_UPDATE_README.md) · [Verification](ADAPTIVE_VERIFICATION.md) · [Development setup](docs/engineering/development.md)

## Why I built ALCOR

After watching more than 500 anime titles, I found it difficult to remember everything I had watched and discover new stories matching my interests. A conventional tracker solves organization but not personalized discovery. Two people can enjoy the same genre for very different reasons: strategic conflict, character growth, world-building or power progression.

I built ALCOR to combine tracking with a trained personal preference model, rather than treating popularity or genre overlap as a complete description of individual taste.

## Project overview

| Area | Implementation |
| --- | --- |
| Public discovery | Browser-first AniList catalogue; independent AniZip episode metadata |
| Private library | Account-isolated saves, wishlists, collections, ratings, notes and progress |
| Identity | Supabase Auth; verified JWT and database access policies |
| Adaptive intelligence | Opt-in, per-account anime/manga models; incremental reversible learning |
| Data | PostgreSQL, Redis caches/quotas, reviewed feature and rating evidence |
| Frontend | React, TypeScript, Vite, TanStack Query |
| Backend | FastAPI, Python, SQLAlchemy/Alembic |
| Numerical core | NumPy, sufficient statistics and regularized regression |

## System architecture

```mermaid
flowchart TD
    U["Browser / React + Vite"] --> P["Public catalogue transport"]
    P --> A["AniList"]
    P --> Z["AniZip episode metadata"]
    U --> S["Supabase Auth"]
    U --> F["FastAPI private APIs"]
    S -->|"Verified JWT"| F
    F --> L["Library, ratings and tracking"]
    F --> R["Redis caches and quotas"]
    L --> D[("PostgreSQL: private data")]
    D --> Q["Coalesced rating-change evidence"]
    Q --> W["Adaptive learning worker"]
    N[("Reviewed authorized features")] --> W
    W --> M[("Per-user model and applied evidence")]
    M --> K["Learned ranking and eligibility"]
    N --> K
    K --> F
    F --> U
```

Guest browsing can operate independently of the private API; saving, tracking and personalization require authenticated services. Provider failures must not erase personal history.

[System baseline](docs/architecture/system-baseline.md) · [Browser-first architecture](docs/architecture/browser-first-catalogue.md)

## Adaptive intelligence

![Adaptive learning architecture and recorded synthetic ranking](docs/readme/adaptive-learning.svg)

### Feature representation

The `narrative-v1` registry defines 32 attributes: 12 genre, 16 narrative and 4 structural features. Unknown attributes are represented separately from observed neutral or absent values.

```text
z = [intercept, 32 centered values, 32 known-data indicators]
dimension = 1 + 32 + 32 = 65
y = (rating - 5.5) / 4.5
```

Narrative examples include strategic conflict, character growth, moral ambiguity, world-building, mystery, pacing and power progression. These are reviewed annotations, not automatic understanding of a story.

### Incremental and reversible training

```text
H = sum(z z^T)
g = sum(z y)
q = sum(y^2)
n = count(observations)

(H + Lambda) w = g
```

The fixed regularization diagonal is 1 for the intercept, 8 for attributes and 32 for known-data indicators. Cholesky decomposition and linear solves produce the model weights. A rating correction subtracts the exact previous contribution and adds the replacement; deletion subtracts it without adding another observation.

```mermaid
sequenceDiagram
    participant U as User
    participant A as API
    participant D as PostgreSQL
    participant W as Adaptive worker
    U->>A: Create, edit or remove rating
    A->>D: Commit rating and dirty evidence
    W->>D: Claim leased job and read evidence
    W->>W: Apply reversible updates and solve
    W->>D: Publish only if revision, epoch, consent and lease match
    U->>A: Request learned recommendations
    A->>D: Load model and eligible annotated candidates
    A->>A: Score, filter and diversify
    A-->>U: Personalized shelf
```

The pilot requires at least 10 usable ratings with nonzero variance and at least 8 known attributes per usable title. These are readiness checks, not accuracy guarantees. The uncertainty signal is an internal leverage proxy, not a probability of enjoyment.

### Recorded demonstration

| Synthetic case (same genres) | First ranked title |
| --- | --- |
| User A favors strategy | Strategy |
| User B favors power progression | Power progression |
| Correct User A's ratings | Power progression |

The recorded demo uses 24 ratings per user, retains the observation count during correction and stores a 17,740-byte numerical statistics blob (not total storage or process memory).

After installing the optional numerical dependency from `backend/requirements-adaptive.txt` in an isolated Python environment, run from the repository root:

```bash
OPENBLAS_NUM_THREADS=1 python scripts/adaptive_demo.py
OPENBLAS_NUM_THREADS=1 python scripts/benchmark_adaptive.py --repeats 30
```

[Feature registry](backend/app/algorithms/adaptive/feature_registry.json) · [Adaptive implementation](backend/app/algorithms/adaptive/) · [Recorded demo](verification/adaptive/demo.json) · [Benchmark record](verification/adaptive/benchmark.json)

## Security and data lifecycle

- Explicit opt-in; learned anime and manga models are independent.
- Reviewed features carry permissions and revisions; revocations fence models through a corpus epoch.
- Migrations 010 and 011 introduce reviewed feature revisions, forced RLS, restricted roles, exact applied evidence and leased training jobs.
- Publishing is fenced by consent, revision, epoch and lease state.
- The training worker is not granted private notes or unrestricted library access.
- Watching or saving alone is not training evidence; explicit ratings and an authorized annotated catalogue are required.

## Project structure

```text
alcor/
├── frontend/
├── backend/
│   ├── app/algorithms/adaptive/
│   └── requirements-adaptive.txt
├── contracts/
├── scripts/
├── verification/adaptive/
├── docs/
├── compose.dev.yml
├── ADAPTIVE_UPDATE_README.md
└── ADAPTIVE_VERIFICATION.md
```

## Local development

Requirements: Node 24, Python 3.12, Git and Docker with Linux containers.

```bash
git clone https://github.com/SachinRamasamy-cloud/alcor.git
cd alcor
docker compose -f compose.dev.yml up -d --wait
```

Use the documented backend lockfile, local role bootstrap and migration procedure before starting the API. For the frontend:

```bash
cd frontend
npm ci
npm run dev
```

Frontend: http://127.0.0.1:5173 · API: http://127.0.0.1:8000

Follow the [local development guide](docs/engineering/development.md) and [adaptive migration prerequisites](ADAPTIVE_UPDATE_README.md). Supabase OAuth and production provider clearance require separate configuration. Do not use production credentials for local testing.

## Validation and release status

| Check | Recorded result |
| --- | --- |
| New adaptive Python suite | 70 passed; 4 real PostgreSQL cases skipped |
| Available backend regression subset | 158 passed (includes the 70 adaptive cases); 45 skipped |
| TypeScript core | 41 passed |
| Executable adapter suite | 26 passed |
| Adaptive transport suite | 7 passed |
| Full backend suite | 7 collection errors (missing Redis dependency) |
| Real PostgreSQL, browser/E2E and recommendation-quality validation | Not executed |

These are historical implementation results, not fresh tests from this README update. See [verification record](ADAPTIVE_VERIFICATION.md). No real-world accuracy or production readiness is claimed.

## Roadmap and boundaries

- Populate an authorized, reviewed real narrative catalogue and evaluate recommendation quality.
- Validate migrations, worker transactions, role isolation and browser flows against real services.
- Review catalogue rights, security and release gates.
- Question delivery, collaborative filtering, pairwise learning, randomized bandits and temporal decay are not integrated in this release.

Development is ongoing; a pushed branch does not constitute a production release. [Handover](docs/engineering/handover.md) · [Master implementation plan](docs/product/ALCOR_MASTER_IMPLEMENTATION_PLAN.md) · [Acceptance record](docs/engineering/acceptance-record.md)

## Author

**Sachin Ramasamy** — Full-Stack Software Engineer

[Portfolio](https://sachinrtech.vercel.app/) · [GitHub](https://github.com/SachinRamasamy-cloud/alcor)
