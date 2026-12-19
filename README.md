# rejected.

Systems / HPC / parallel-computing conference deadlines, and where your paper can go next after a rejection.

Pick the venue that rejected you. The site ranks other venues by topic overlap and by whether you can still make their deadline. A month-by-month timeline shows whether you could fall back again if the next one also says no.

```sh
npm install
npm start        # dev server at http://localhost:8000, reloads on change
npm run build    # writes the static site to _site/
```

## Adding or fixing a conference

Each conference edition is one YAML file:

```
conferences/
  categories.yaml        # allowed category keys
  2027/
    ipdps.yaml
    sc.yaml
    spaa-cycle-2.yaml    # one file per submission cycle
```

To update dates, edit the file. To add a venue, copy a similar file into the folder for its **edition year** (the year in the conference name, e.g. SC '27 → `2027/`, even if the deadline falls in 2026).

`npm run build` checks every file. A missing field, a malformed date, an unknown category or the wrong year folder fails the build with a message naming the file, and CI runs the same check on every pull request.

### Fields

```yaml
short: SC                       # required. Acronym shown in the table
year: 2027                      # required. Must match the folder name
cycle: Spring                   # optional. For venues with several deadlines per year
full: International Conference for High Performance Computing, ...   # required
cfp: https://...                # link to the call for papers
categories: [hpc, parallel, perf]   # required. Most important first: the first one counts double for relevance
estimated: true                 # true if the CFP is not out and dates are projected
basedOn: SC26 (paper Apr 8)     # required when estimated: true

# Dates are YYYY-MM-DD. Use null if unknown.
abstract: 2027-04-01
paper: 2027-04-08               # required
notification: 2027-07-01
confStart: 2027-11-14
confEnd: 2027-11-19
location: Denver, CO, USA

policy:                         # all optional; null = unknown
  pages: 10 pages, IEEE 2-col
  # These five are filters on the site, so they only take the listed values:
  refsCount: false              # true | false   do references count toward the page limit?
  appendixRule: outside-limit   # outside-limit | counts | not-allowed
  blind: double                 # double | single
  rebuttal: true                # true | false
  arxivAllowed: true            # true | false   may you post a preprint before/during review?
  # Free-text details shown in the "policies" panel:
  appendix: Bibliography and AD/AE appendices not counted
  arxiv: Allowed if not in another peer-reviewed venue
  ai: Disclose AI-generated text in acknowledgments
  other: Reproducibility badges

notes: Anything uncertain.
```

When a CFP comes out, replace the projected dates, set `estimated: false`, delete `basedOn` and point `cfp` at the new call. Include the CFP link in the PR description.

To add a category, add it to `conferences/categories.yaml`.

## How relevance works

Relevance is the share of the rejected venue's categories that the other conference also covers. Each venue's first category counts double. Venues whose first deadline falls before *rejection date + turnaround* rank lower. Early-reject or quick-reject rounds (e.g. ASPLOS) are ignored.

## Layout

| Path | What |
| --- | --- |
| `conferences/` | The data, one YAML file per conference |
| `src/_data/conferences.js` | Loads and validates the YAML files |
| `src/index.njk` | The page |
| `src/app.js` | Sorting, filtering, timeline and table (plain browser JS) |
| `src/style.css` | Styles on top of [Pico CSS](https://picocss.com) |

Similar trackers: [sys-deadlines](https://sys-deadlines.github.io/), [ccfddl](https://ccfddl.com/), [WikiCFP](http://www.wikicfp.com/).
