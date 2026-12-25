# Real-Device & Hosted Demo Verification Checklist
Health Scam Checker

This checklist validates the capture pipeline, permissions, device capabilities, and network resilience across supported and unsupported target environments prior to live demonstration.

---

## 1. Desktop Browser Verification Matrix

| Verification Item | Chrome (macOS / Win) | Edge (Windows) | Firefox (macOS / Win) | Safari (macOS 13+) | Expected Result | Pass/Fail |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Visible Capture Controls** | [ ] | [ ] | [ ] | [ ] | Start/Stop button clearly renders; reflects active capture state. | PENDING |
| **Permission Request Prompt** | [ ] | [ ] | [ ] | [ ] | Browser displays native screen/tab sharing selector. | PENDING |
| **Permission Denied Handling**| [ ] | [ ] | [ ] | [ ] | Graceful cancellation message; no crash; returns to Idle status. | PENDING |
| **Screen / Tab Video Stream** | [ ] | [ ] | [ ] | [ ] | Video frames stream to in-memory OCR worker. | PENDING |
| **Screen / Tab Audio Stream** | [ ] | [ ] | [ ] | [ ] | System/tab audio captures cleanly when selected. | PENDING |
| **Stop Teardown & Clean Exit**| [ ] | [ ] | [ ] | [ ] | All `MediaStreamTrack` instances stopped; camera/recording indicator vanishes. | PENDING |
| **Real vs Demo Distinction**  | [ ] | [ ] | [ ] | [ ] | UI explicitly indicates "Live Capture Active" vs "Demo Benchmark Mode". | PENDING |

---

## 2. Mobile Browser Verification Matrix (Android Chrome & iOS Safari)

| Verification Item | Mobile Browser Behavior | Verification Criterion | Status |
| :--- | :--- | :--- | :--- |
| **`getDisplayMedia` Capability** | Not supported in mobile Web standards | Application detects absence of API without crashing. | PENDING |
| **Explicit Error Notice** | Displays user guidance | Clearly states screen capture is unavailable on mobile; invites user to test Demonstration Mode. | PENDING |
| **No Fabricated Findings** | Zero false confidence | Mobile UI NEVER presents pre-canned data as a live screen scan. | PENDING |
| **Interactive Demo Evaluation**| Full text & sample claim runner | Mobile users can test the live Check 3 literature retrieval by typing or selecting sample claims. | PENDING |

---

## 3. Network Interruption & Recovery Verification

| Test Scenario | Procedure | Expected System Response | Status |
| :--- | :--- | :--- | :--- |
| **API Timeout during Retrieval** | Simulate latency > 10s on PubMed/ClinicalTrials.gov | Graceful retry (1x), followed by fallback to `INSUFFICIENT_EVIDENCE` with timeout notice. | PENDING |
| **Intermittent Offline State** | Disconnect Wi-Fi during live check | User alerted to network disruption; capture paused; no uncaught Promise rejection. | PENDING |
| **Reconnection Recovery** | Re-enable Wi-Fi | Check 3 pipeline resumes queries cleanly without duplicate requests. | PENDING |

---

## 4. Teardown & Media Stream Resource Audit

- [ ] Every video track explicitly invokes `.stop()` upon stop action.
- [ ] Every audio track explicitly invokes `.stop()` upon stop action.
- [ ] Web Audio `AudioContext` closed upon teardown to prevent audio buffer leaks.
- [ ] Memory footprint does not grow unboundedly during continuous video capture.
- [ ] Temporary frames zeroed out in memory; zero disk writes of raw user media.
