# Public breach-loss reference data (VCDB)

`losses.json` is an adaptation of the **VERIS Community Database (VCDB)**, https://github.com/vz-risk/VCDB,
licensed under the **Creative Commons Attribution-ShareAlike 4.0 International** licence (full text in `LICENSE`).
This file, and any further adaptation of it, is distributed under the same licence. The licence covers this data
only; the AEGIS-TRC source code is not affected.

## What it contains

Confirmed security incidents from VCDB that state a loss amount, restated for use as loss-magnitude evidence:

- Incident year 2000 or later; amounts in US dollars (USD, or unstated with a US victim). Other currencies are skipped.
- Amounts are restated in 2025 US dollars with the BLS CPI-U annual average (U.S. city average, all items).
- Itemised losses are split the FAIR way: primary (asset and fraud, business disruption, operating costs, response
  and recovery) and secondary (legal and regulatory, brand damage, competitive advantage).
- VERIS asset varieties are mapped to AEGIS asset classes; people, paper media and kiosks map to none.
- Amounts above $50 billion are excluded as data-entry errors and listed under `excluded`.
- Each incident keeps its VCDB id and the public report it was coded from (`reference`).

## How AEGIS-TRC uses it

Model A matches incidents caused by external attacks (hacking, malware, social engineering) on the same asset class,
then the organisation's industry and size, and blends the fitted loss range with the asset-value range using a
capped credibility weight (governed model parameters `loss.external.*`). See `src/engine/externalLoss.ts`.

Public breach reports over-represent large, newsworthy incidents in the US; that bias is why the weight is capped.

## Rebuilding

    git clone --depth 1 https://github.com/vz-risk/VCDB.git /tmp/VCDB
    python3 -I scripts/build-vcdb-losses.py /tmp/VCDB reference/vcdb/losses.json

The VCDB commit and date used are recorded in `losses.json` (`source_commit`, `source_date`).
