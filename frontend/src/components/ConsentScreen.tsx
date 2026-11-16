// Show the consent choices before any profile information is collected
export default function ConsentScreen({ checks, setChecks, onContinue, onDecline, busy, error }) {
  return <main className="auth-shell">
    <div className="auth-bg" />
    <div className="auth-container consent-container">
      <div className="consent-card">
        <div className="consent-header">
          <div className="consent-icon">🔐</div>
          <h1 className="consent-title">Your data, your rules</h1>
          <p className="consent-sub">Before we collect any health information, here's exactly how WellnessAI works.</p>
        </div>
        <div className="consent-features">
          <div className="consent-feature"><span className="cf-icon">🕵️</span><div><div className="cf-title">No PII to AI</div><div className="cf-desc">Your name and email are stripped before any health data reaches an AI model.</div></div></div>
          <div className="consent-feature"><span className="cf-icon">🔒</span><div><div className="cf-title">Encrypted end-to-end</div><div className="cf-desc">TLS in transit, AES-256 at rest. Only you can read your health records.</div></div></div>
          <div className="consent-feature"><span className="cf-icon">📤</span><div><div className="cf-title">Always portable</div><div className="cf-desc">Export everything as JSON or CSV, or delete it all — any time, no questions asked.</div></div></div>
        </div>
        <div className="consent-info">
          <p><strong>What we collect:</strong> age, gender, height, weight, occupation type, activity level, sleep and hydration habits, dietary preferences and restrictions, health limitations, fitness assessment, and the goals you set.</p>
          <p><strong>Why:</strong> to calculate your BMI and wellness score, track progress toward your goals, and generate personalised recommendations. You can revoke any of this later in <em>Privacy &amp; Settings</em>.</p>
          <p><strong>Important:</strong> WellnessAI is not a medical device. Insights are informational only — always consult a clinician for medical decisions.</p>
        </div>
        <div className="consent-checkboxes">
          <label className="consent-check"><input type="checkbox" checked={checks.terms_of_service} onChange={(event) => setChecks((current) => ({ ...current, terms_of_service: event.target.checked }))} /><span className="checkmark" /><span><strong>Terms of service (required)</strong> — I accept the terms and understand WellnessAI is not a medical service.</span></label>
          <label className="consent-check"><input type="checkbox" checked={checks.health_data} onChange={(event) => setChecks((current) => ({ ...current, health_data: event.target.checked }))} /><span className="checkmark" /><span><strong>Health data processing (required)</strong> — I explicitly consent to WellnessAI collecting and processing my health and fitness data as described above.</span></label>
          <label className="consent-check"><input type="checkbox" checked={checks.ai_processing} onChange={(event) => setChecks((current) => ({ ...current, ai_processing: event.target.checked }))} /><span className="checkmark" /><span><strong>AI-powered insights (optional)</strong> — allow anonymised metrics to be sent to an AI provider for personalised recommendations. Off means you get rule-based guidance only.</span></label>
        </div>
        {error && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{error}</div></div>}
        <button className="btn btn-primary btn-block btn-lg" disabled={!checks.terms_of_service || !checks.health_data || busy} onClick={onContinue}>{busy ? 'Saving…' : 'Agree and continue'}</button>
        <div className="consent-footer"><a onClick={onDecline}>Decline and sign out</a></div>
      </div>
    </div>
  </main>
}
