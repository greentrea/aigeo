# Scientific data validation

Run `npm test` for 12 focused application-data checks. These import the actual TypeScript data module and read the released snapshot files. They verify:

- Exact and nearest temporal matching, including ties resolved toward the earlier known year and exclusion of undated records.
- Cumulative mass-balance totals restart after missing annual years. They retain source annual uncertainty for inspection without presenting it as cumulative uncertainty.
- Geodetic elevation/volume observations remain totals over original multi-year intervals; no annual rate or missing observation is fabricated.
- Seasonal values preserve their original annual and midseason dates, date uncertainty and individual measurement uncertainty.
- True zero balances remain measurements; missing annual balances are omitted.
- Rhone 2025 measured mass balance is **−1.115 m w.e.**, while its explicitly identified modelled AMCE outline estimate is **−1.436 m w.e.**. References and original observation dates remain attached.
- AMCE years, values and uncertainties align and separate outlines remain selectable.
- Dated state area and its uncertainty both convert from m² to km².
- The complete catalogue has 214,649 unique FoG IDs. Multiple-outline glaciers do not receive an arbitrary single-outline overview statistic.
- GlaThiDa uses its own survey IDs and packed point rows, with only unambiguous published crosswalks attached to FoG glaciers.
- Full WGI inventory counts reconcile with independent WFS hits. Separate photo/topographic epochs, repeated source IDs, native namespaces and leading identifier zeroes are retained.
- Gzip loading works whether hosting returns compressed bytes or already decompressed JSON.

The larger ingestion audit is `python scripts/verify_data.py`. It reconciles every FoG source table's row count against the integrated records plus separately preserved unlinked records. It validates all 217 glacier bucket IDs, every AMCE array alignment, all 3,854,279 thickness point bucket IDs and all 5,141 GlaThiDa survey summaries. This audit passed on the delivered data. Source archive SHA-256 hashes, counts and orphan counts are recorded in `/aigeo/firn/data/ingestion-report.json`.

These checks validate data handling and provenance; they do not constitute independent field validation of the observations or validation of automatically extracted surface features. Original source uncertainties, flags and references remain authoritative. Derived terrain layers have separate methods and limitations in their analysis manifest.
