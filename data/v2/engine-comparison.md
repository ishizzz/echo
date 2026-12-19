# Engine v1 vs v2 on saved outputs

v1 frozen at freeze-sonnet-hybrid-v1 (11 files verified). No model calls. Gold labels at 9832449.

**The held-out set is exposed:** v2 was designed after seeing its errors, so these are development results, not independent held-out performance.

| Set | Method | v1 verdicts | v2 verdicts | v1 false-supported | v2 false-supported |
|---|---|---|---|---|---|
| Development (11 claims) | rules | 8/11 | 8/11 | 0 | 0 |
| Development (11 claims) | sonnet | 9/11 | 9/11 | 0 | 0 |
| Development (11 claims) | sonnet-hybrid | 10/11 | 10/11 | 0 | 0 |
| Exposed held-out (19 claims) | rules | 7/19 | 10/19 | 2 | 0 |
| Exposed held-out (19 claims) | sonnet | 10/19 | 15/19 | 3 | 1 |
| Exposed held-out (19 claims) | sonnet-hybrid | 9/19 | 16/19 | 2 | 1 |

## False-supported verdicts

- v1 exposed rules: trailhead-mobile "Crash-free session rate 99.5%" (gold unsupported)
- v1 exposed rules: workforce-sso "SSO works with Okta and Azure AD" (gold contradicted)
- v1 exposed sonnet: coldchain-fleet "OTA success at least 98% per wave" (gold contradicted)
- v1 exposed sonnet: trailhead-mobile "Offline mode works on iOS 15+" (gold unverified)
- v1 exposed sonnet: workforce-sso "Login handles at least 5,000 concurrent users" (gold unverified)
- v1 exposed sonnet-hybrid: trailhead-mobile "Offline mode works on iOS 15+" (gold unverified)
- v1 exposed sonnet-hybrid: workforce-sso "Login handles at least 5,000 concurrent users" (gold unverified)
- v2 exposed sonnet: trailhead-mobile "Offline mode works on iOS 15+" (gold unverified)
- v2 exposed sonnet-hybrid: trailhead-mobile "Offline mode works on iOS 15+" (gold unverified)

## Changed verdicts (exposed set)

| Method | Claim | Gold | v1 | v2 |
|---|---|---|---|---|
| rules | Tax calculation averages under 150 ms | supported | ✗ unsupported | ✓ supported |
| rules | Inference p99 under 80 ms | unverified | ✓ unverified | ✗ unsupported |
| rules | Model server supports A/B traffic splitting | supported | ✗ unsupported | ✓ supported |
| rules | Crash-free session rate 99.5% | unsupported | ✗ supported | ✓ unsupported |
| rules | SSO works with Okta and Azure AD | contradicted | ✗ supported | ✓ contradicted |
| sonnet | OTA success at least 98% per wave | contradicted | ✗ supported | ✗ unsupported |
| sonnet | Tax calculation averages under 150 ms | supported | ✗ unsupported | ✓ supported |
| sonnet | Model server supports A/B traffic splitting | supported | ✗ unsupported | ✓ supported |
| sonnet | Cold start around 1800 ms on mid-range Android | contradicted | ✗ unverified | ✓ contradicted |
| sonnet | Login handles at least 5,000 concurrent users | unverified | ✗ supported | ✓ unverified |
| sonnet | MFA does not store TOTP secrets in plaintext | supported | ✗ missing | ✓ supported |
| sonnet-hybrid | OTA success at least 98% per wave | contradicted | ✗ unverified | ✓ contradicted |
| sonnet-hybrid | Tax calculation averages under 150 ms | supported | ✗ unsupported | ✓ supported |
| sonnet-hybrid | Model server supports A/B traffic splitting | supported | ✗ unsupported | ✓ supported |
| sonnet-hybrid | Cold start around 1800 ms on mid-range Android | contradicted | ✗ unverified | ✓ contradicted |
| sonnet-hybrid | Crash-free session rate 99.5% | unsupported | ✗ contradicted | ✓ unsupported |
| sonnet-hybrid | Login handles at least 5,000 concurrent users | unverified | ✗ supported | ✓ unverified |
| sonnet-hybrid | MFA does not store TOTP secrets in plaintext | supported | ✗ missing | ✓ supported |

## Changed verdicts (development set)

