# Builds the final gold labels: author labels plus the adjudication decisions in ADJUDICATION.md.
import json, copy, re

def load(who, slug): return json.load(open(f'{who}/{slug}.labels.json'))
def from_blind(slug, match):
    return copy.deepcopy(next(s for s in load('blind-labels', slug)['statements'] if s['match'] == match))

gold = {}
for slug in ['catalog-search', 'coldchain-fleet', 'ledger-billing', 'recs-serving', 'trailhead-mobile', 'workforce-sso']:
    g = load('author-labels', slug); g['split'] = 'test'; gold[slug] = g
S = lambda slug: gold[slug]['statements']

# 1, 2
S('coldchain-fleet').append(from_blind('coldchain-fleet', 'bootloader checksum mismatch on rev B boards'))
s = from_blind('coldchain-fleet', 'timestamps drift ~4 s/day on rev B'); s.update(outcome='fail', quantities=[])
s['note'] = 'Approximately 4 s/day; unit not supported by the frozen label guide.'; S('coldchain-fleet').append(s)
# 3, 4: author labels kept
# 5, 6
S('trailhead-mobile').append(from_blind('trailhead-mobile', 'Resume app after region download completes'))
s = from_blind('trailhead-mobile', 'Maps go blank offline.')
s['note'] = 'Customer-reported (App Store review), not an independently verified test result.'; S('trailhead-mobile').append(s)
# 7
c = next(c for c in gold['trailhead-mobile']['claims'] if 'M2' in c['roles'] and 'M7' in c['roles'])
c['verdict'] = 'unverified'; c['roles']['M8'] = 'evidence'
c['categories'] = [x for x in c['categories'] if x != 'supported'] + ['ambiguous']
c['note'] = 'M7 supports; M8 is a customer-reported failure, unverified. Recommended check: reproduce on iOS 15 offline.'
# 8
sso = S('workforce-sso')
old = next(s for s in sso if s['issue'] == 'A6' and s['match'].startswith('run 2 timed out'))
sso.remove(old)
base = {'issue': 'A6', 'kind': 'measurement', 'subject': old['subject'], 'scope': 'staging', 'optionalQuantities': [{'value': 5000, 'unit': 'users'}]}
sso += [
    {**base, 'id': 'a6-run2-fail', 'match': 'run 2 timed out', 'quantities': [], 'outcome': 'fail'},
    {**base, 'id': 'a6-rerun-pass', 'match': 'rerun passed', 'quantities': [], 'outcome': 'pass'},
    {**base, 'id': 'a6-error-rate', 'match': 'error rate 0.2% on the passing runs', 'quantities': [{'value': 0.2, 'unit': 'percent'}], 'metric': 'error rate', 'outcome': None},
]
# 9
s = from_blind('workforce-sso', 'login 503s for ~6 min'); s.update(outcome='fail', quantities=[], scope=None)
s['note'] = 'Approximately 6 minutes; unit not supported by the frozen label guide.'; sso.append(s)
# 10: author's "strengthens" kept

# Validate, then write.
for slug, g in gold.items():
    data = json.load(open(f'dataset/{slug}.json'))
    texts = {i['id']: '\n'.join([i['summary'], *i.get('description', [])]) for i in data['issues']}
    texts = {k: re.sub(r'\{\{(\w+)\}\}', r'\1', v) for k, v in texts.items()}
    ids = [s['id'] for s in g['statements']]
    assert len(ids) == len(set(ids)), (slug, 'duplicate ids')
    for s in g['statements']:
        assert texts[s['issue']].count(s['match']) == 1, (slug, s['match'])
    kinds = {s['id']: s['kind'] for s in g['statements']}
    for c in g['claims']:
        assert all(kinds.get(m) == 'assertion' for m in c['members']), (slug, c['name'])
        assert all(k in texts for k in c['roles']), (slug, c['name'])
    json.dump(g, open(f'gold/{slug}.labels.json', 'w'), indent=1)
print('gold written and validated')
