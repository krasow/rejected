# rejected.

Systems / HPC conference deadlines, and where to resubmit after a conference rejection.

> **Disclaimer:** this repo was made with AI and is mainly a personal tool for brainstorming next steps after a conference rejection. Dates and policies may be wrong, so always check the official call for papers. To add a conference or fix information, please open a PR. The [PR template](.github/pull_request_template.md) walks you through it.

```sh
npm install
npm start        # http://localhost:8000
npm run build    # static site in _site/
```

## Adding or fixing a conference

Each conference edition is one file: `conferences/<year>/<name>.yaml`. The year is the edition's year (SC '27 goes in `2027/`). The build validates every file, and CI runs it on each PR.

```yaml
short: SC                       # required
year: 2027                      # required, must match the folder
cycle: Spring                   # optional, for multi-deadline venues
full: International Conference for High Performance Computing, ...   # required
cfp: https://...
categories: [hpc, parallel]     # required, from categories.yaml; the first counts double for relevance
rank:
  ccf: 'A'                      # A | B | C | null. Only from the 2026 (7th ed.) PDF on ccf.org.cn/Academic_Evaluation/home (the per-category pages still show 2022)
  core: 'A'                     # A* | A | B | C | 'National: <country>' | 'National/Regional' | null. Only from portal.core.edu.au (ICORE2026)
estimated: false                # true = CFP not out, dates guessed
basedOn: null                   # required if estimated, e.g. "SC26 (paper Apr 8)"

abstract: 2027-03-25            # dates are YYYY-MM-DD, null if unknown
paper: 2027-04-01               # required
deadlineTimezone: AoE           # AoE | UTC | UTC-4 | UTC+5:30 ... null if unknown
deadlineTime: "23:59"           # optional, defaults to 23:59
notification: 2027-07-01
confStart: 2027-11-14
confEnd: 2027-11-19
location: Denver, CO, USA

policy:                         # null = unknown
  pageLimit: 10                 # whole number: submission page limit (used for sorting)
  pageNotes: IEEE 2-col; +1 page camera-ready   # free-text details
  refsCount: false              # true | false (references count toward the page limit)
  appendixRule: outside-limit   # outside-limit | counts | not-allowed
  blind: double                 # double | single
  rebuttal: true                # true | false
  arxivAllowed: true            # true | false
  appendix: ...                 # free-text details for the policies panel
  arxiv: ...
  ai: ...
  other: ...

notes: Anything uncertain.
```

When a CFP is published, update the dates, set `estimated: false`, and link the CFP in your PR.
