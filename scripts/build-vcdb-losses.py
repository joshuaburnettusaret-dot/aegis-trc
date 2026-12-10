#!/usr/bin/env python3
"""
Builds reference/vcdb/losses.json: public breach losses from the VERIS Community Database (VCDB).

    git clone --depth 1 https://github.com/vz-risk/VCDB.git /tmp/VCDB
    python3 -I scripts/build-vcdb-losses.py /tmp/VCDB reference/vcdb/losses.json

VCDB is (c) the VERIS Community Database contributors, licensed CC BY-SA 4.0. The output is an adaptation and is
distributed under the same licence (reference/vcdb/LICENSE). Only incidents with a stated loss amount are kept.

Rules (documented in reference/vcdb/README.md):
- Confirmed security incidents, incident year 2000 or later, positive overall amount.
- Currency: USD, or unstated with the victim in the US. Other currencies are skipped (no historical FX applied).
- Amounts are restated in 2025 US dollars with the BLS CPI-U annual average (table below).
- FAIR split of itemised losses: primary = asset and fraud, business disruption, operating costs, response and recovery;
  secondary = legal and regulatory, brand damage, competitive advantage. Unitemised incidents keep only the total.
- Amounts above $50 billion are excluded as data-entry errors (larger than any reported breach); they are listed under 'excluded'.
- VERIS asset varieties map to AEGIS asset classes; people, media and kiosk assets map to none.
"""
import glob, json, os, subprocess, sys

# BLS CPI-U, U.S. city average, all items, annual average (1982-84=100). 2025 is the base (latest full calendar year).
CPI = {2000: 172.2, 2001: 177.1, 2002: 179.9, 2003: 184.0, 2004: 188.9, 2005: 195.3, 2006: 201.6, 2007: 207.3, 2008: 215.3,
       2009: 214.5, 2010: 218.1, 2011: 224.9, 2012: 229.6, 2013: 233.0, 2014: 236.7, 2015: 237.0, 2016: 240.0, 2017: 245.1,
       2018: 251.1, 2019: 255.7, 2020: 258.8, 2021: 271.0, 2022: 292.7, 2023: 304.7, 2024: 313.7, 2025: 321.9}
BASE_YEAR = 2025

PRIMARY = {'Asset and fraud', 'Business disruption', 'Operating costs', 'Response and recovery'}
SECONDARY = {'Legal and regulatory', 'Brand damage', 'Competitive advantage'}

def asset_class(variety: str):
    v = variety or ''
    if v == 'S - Web application': return 'EXT_WEB'
    if v in ('S - Database', 'S - File'): return 'DATA_STORE'
    if v in ('S - Authentication', 'S - Directory'): return 'IDENTITY_INFRA'
    if v in ('S - SCADA', 'S - ICS'): return 'OT_ICS'
    if v == 'S - Mail' or v.startswith('N - '): return 'EXT_NET'
    if v.startswith('S - '): return 'INT_SERVER'
    if v in ('U - Desktop or laptop', 'U - Desktop', 'U - Laptop', 'U - POS terminal', 'U - Mobile phone', 'U - Tablet'): return 'INT_ENDPOINT'
    return None

def size_band(count: str):
    c = (count or '').strip()
    if c in ('1 to 10', '11 to 100', '101 to 1000', 'Small'): return 'small'
    if c in ('1001 to 10000', '10001 to 25000', '25001 to 50000', '50001 to 100000', 'Over 100000', 'Large'): return 'large'
    return None

def main(repo, out):
    commit = subprocess.run(['git', '-C', repo, 'log', '-1', '--format=%H %cs'], capture_output=True, text=True).stdout.split()
    events, excluded = [], []
    for f in sorted(glob.glob(os.path.join(repo, 'data/json/validated/*.json'))):
        with open(f) as fh:
            d = json.load(fh)
        if d.get('security_incident') != 'Confirmed':
            continue
        imp = d.get('impact', {})
        total = imp.get('overall_amount')
        year = d.get('timeline', {}).get('incident', {}).get('year')
        if not isinstance(total, (int, float)) or total <= 0 or not isinstance(year, int) or year not in CPI:
            continue
        countries = d.get('victim', {}).get('country', []) or []
        cur = imp.get('iso_currency_code')
        if not (cur == 'USD' or (cur is None and countries == ['US'])):
            continue
        k = CPI[BASE_YEAR] / CPI[year]
        if total * k > 50e9:
            excluded.append({'id': d.get('incident_id'), 'total': total, 'reason': 'implausible amount (> $50 billion)'})
            continue
        prim = sum(l.get('amount') or 0 for l in imp.get('loss', []) if l.get('variety') in PRIMARY)
        sec = sum(l.get('amount') or 0 for l in imp.get('loss', []) if l.get('variety') in SECONDARY)
        itemised = prim > 0 or sec > 0
        actions = sorted(a for a in d.get('action', {}) if a in ('hacking', 'malware', 'social', 'misuse', 'error', 'physical'))
        classes = sorted({c for c in (asset_class(a.get('variety')) for a in d.get('asset', {}).get('assets', [])) if c})
        industry = str(d.get('victim', {}).get('industry') or '')
        ref = d.get('reference') or ''
        events.append({
            'id': d.get('incident_id'), 'year': year, 'classes': classes, 'actions': actions,
            'ransomware': 'Ransomware' in (d.get('action', {}).get('malware', {}).get('variety') or []),
            'industry': industry[:2] if industry[:2].isdigit() and industry[:2] != '00' else None,
            'size': size_band(d.get('victim', {}).get('employee_count')),
            'country': countries[0] if len(countries) == 1 else None,
            'total_usd': round(total * k),
            'primary_usd': round(prim * k) if itemised and prim > 0 else None,
            'secondary_usd': round(sec * k) if itemised and sec > 0 else None,
            'reference': ref.split(';')[0].strip()[:300] or None,
        })
    doc = {
        'source': 'VERIS Community Database (VCDB)', 'source_url': 'https://github.com/vz-risk/VCDB',
        'source_commit': commit[0] if commit else None, 'source_date': commit[1] if len(commit) > 1 else None,
        'license': 'CC BY-SA 4.0', 'license_url': 'https://creativecommons.org/licenses/by-sa/4.0/',
        'attribution': 'Adapted from the VERIS Community Database (https://github.com/vz-risk/VCDB), CC BY-SA 4.0. '
                       'Changes: filtered to incidents with stated USD losses, restated in 2025 USD (BLS CPI-U), FAIR loss split, asset class mapping.',
        'currency': 'USD', 'price_year': BASE_YEAR, 'cpi_source': 'BLS CPI-U U.S. city average, all items, annual average',
        'excluded': excluded,
        'events': events,
    }
    with open(out, 'w') as fh:
        json.dump(doc, fh, indent=0, separators=(',', ':'))
        fh.write('\n')
    print(f'{len(events)} events written to {out}')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
