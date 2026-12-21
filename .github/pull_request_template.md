## What does this PR do?

- [ ] Adds a new conference
- [ ] Updates dates (e.g. the call for papers was published)
- [ ] Fixes policy info (page limit, appendix, arXiv, etc.)
- [ ] Something else:

**Conference(s):** <!-- e.g. SC '27 -->

**Source:** <!-- link to the official call for papers, so the change can be checked -->

## Checklist

- [ ] Each conference edition is one file at `conferences/<year>/<name>.yaml`, with several deadlines listed under `rounds:` (new conference? copy an existing file and edit it)
- [ ] Dates are `YYYY-MM-DD`. Unknown values are left out (no need to write `null`)
- [ ] Dates come from the official call for papers. If you guessed them from last year, set `estimated: true` and say where in `basedOn`
- [ ] `categories` only uses keys from `conferences/categories.yaml`
- [ ] `rank` comes from the official lists only (CCF 2026 7th-edition PDF from ccf.org.cn, ICORE2026 on portal.core.edu.au), matched by full conference name, not just acronym. Not listed = leave it out

You don't need to build anything locally. A check runs automatically on this PR and points to any file with a problem.
