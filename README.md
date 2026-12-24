# VANTA Football Predictor

Public-facing, mobile-first football probability calculator prototype.

## Current status
This is a static front-end prototype. It calculates Poisson probabilities from user-entered expected-goals inputs. It does **not** fetch live fixtures, injuries, lineups, xG, or odds. It has no user accounts, database, or AI integration yet.

## Run locally
Open `index.html` in a modern browser, or serve this directory with any static web server.

## Deploy free with GitHub Pages
1. Upload all project files to the root of your GitHub repository.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**.
4. Select `main` and `/ (root)`, then Save.
5. Wait for GitHub Pages to publish the site.

Alternative: import the repository into Cloudflare Pages and use no build command; set output directory to `/`.

## Model
For each team, goals are modeled using a Poisson distribution with the supplied lambda (expected goals). The match score matrix is enumerated from 0–10 goals per team. Markets include 1X2, over/under 2.5 goals, both teams to score, and the most likely exact score.

## Roadmap
- Trusted football data provider integration.
- Historical backtesting and probability calibration.
- Elo ratings and team-specific xG estimation.
- Authentication and user history.
- Admin dashboard and server-side API proxy.

## Responsible use
Probabilities are estimates, not guarantees or betting advice. A numerical threshold such as 90% is not evidence of 90% real-world accuracy without calibration and out-of-sample validation.
