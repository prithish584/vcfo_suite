# MCA V3 portal data (captured form schemas)

The field structure of the MCA V3 e-filing forms, taken from recorder captures of the live portal
on 2026-09-23. It is the source for the `mca-v3` portal pack (`src/lib/assist-agents/packs/mca-v3.json`
in Suite), the MCA recipes (`src/lib/assist-agents/recipes/*.json`) and the generated mock portal
pages (`../../mock-portal/build-mocks.mjs`). Suite's recipe tests check every recipe key against
these files.

`schemas/<form>.json` holds one schema per form. Each field keeps its AEM node id, its key and
semantic classes (the class MCA puts on `.guideFieldNode`, for example `proposedname1` or `din7a`),
its label, type, mandatory flag, widget id and name, maxlength and option set. Static text blocks
are dropped. `index.json` lists the real form URLs.

| Form | URL path | Captured fields |
|---|---|---|
| SPICe+ Part A | `/content/mca/global/en/mca/e-filing/incorporation-change-services/spice.html` | 105 |
| SPICe+ Part B | `.../incorporation-change-services/SpicePartB.html` | 1,177 |
| AGILE-PRO-S | `.../incorporation-change-services/AgilePro.html` | 210 |
| INC-33 e-MoA | `.../incorporation-change-services/INC-33.html` | 128 |
| INC-34 e-AoA | `.../incorporation-change-services/INC-34.html` | 128 |
| INC-9 | `.../incorporation-change-services/INC-9.html` | 286 |
| Login | `/content/mca/global/en/foportal/fologin.html` | 41 (kept only so the guards can be tested against the real login page; never filled) |

## Privacy

The schemas hold field structure only: no value typed into any field. The option sets are the
portal's own lists. One dependent list (Part B `Area1`) holds the localities the portal offered
for the PIN code used during the capture; that is public portal data, not a client's record. Any
option shaped like a DIN, PAN, Aadhaar, email or mobile number was dropped. Raw captures (page
HTML, screenshots, network logs) never enter git.

## What was not captured

Part B sections 6 to 10 (OPC nomination, stamp duty, PAN and TAN, attachments, declaration) and the
Part A "significance of the coined word" and trademark questions were not in the captures. Recipe
fields for them are `askUser` with a note, until a new capture confirms their keys.
