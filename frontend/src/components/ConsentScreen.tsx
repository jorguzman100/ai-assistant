// Show the consent choices before any profile information is collected
import type { ConsentScreenProps } from '../types'

export default function ConsentScreen({ checks, setChecks, onContinue, onDecline, busy, error }: ConsentScreenProps) {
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
          <div className="consent-feature"><span className="cf-icon">🕵️</span><div><div className="cf-title">Your AI choices</div><div className="cf-desc">Your AI consent and selected data fields are saved in Privacy &amp; Settings.</div></div></div>
          <div className="consent-feature"><span className="cf-icon">🔒</span><div><div className="cf-title">Account security</div><div className="cf-desc">Use email verification, password reset, and optional two-factor sign-in to protect account access.</div></div></div>
          <div className="consent-feature"><span className="cf-icon">📤</span><div><div className="cf-title">Account control</div><div className="cf-desc">Review your consent history or delete your account and stored data in Privacy &amp; Settings.</div></div></div>
        </div>
        <div className="consent-info">
          <p><strong>What we collect:</strong> age, gender, height, weight, occupation type, activity level, sleep and hydration habits, dietary preferences and restrictions, health limitations, fitness assessment, and the goals you set.</p>
          <p><strong>Why:</strong> to calculate your BMI and wellness score, track progress toward your goals, and provide recommendations. You can change your AI and sharing choices later in <em>Privacy &amp; Settings</em>.</p>
          <p><strong>Connection security:</strong> local Docker and manual development use TLS between your browser, the app, and the database when set up as described. Health values, history snapshots, and TOTP authenticator secrets are encrypted at rest. Account email addresses and record timestamps are stored separately.</p>
          <p><strong>Important:</strong> WellnessAI is not a medical device. Insights are informational only — always consult a clinician for medical decisions.</p>
        </div>
        <div className="consent-checkboxes">
          <label className="consent-check"><input type="checkbox" checked={checks.terms_of_service} onChange={(event) => setChecks((current) => ({ ...current, terms_of_service: event.target.checked }))} /><span className="checkmark" /><span><strong>Terms of service (required)</strong> — I accept the terms and understand WellnessAI is not a medical service.</span></label>
          <label className="consent-check"><input type="checkbox" checked={checks.health_data} onChange={(event) => setChecks((current) => ({ ...current, health_data: event.target.checked }))} /><span className="checkmark" /><span><strong>Health data processing (required)</strong> — I explicitly consent to WellnessAI collecting and processing my health and fitness data as described above.</span></label>
          <label className="consent-check"><input type="checkbox" checked={checks.ai_processing} onChange={(event) => setChecks((current) => ({ ...current, ai_processing: event.target.checked }))} /><span className="checkmark" /><span><strong>AI-powered insights (optional)</strong> — allow the selected health data fields to be used for AI recommendations. This choice is optional and can be changed later.</span></label>
        </div>
        {error && <div className="auth-banner danger"><span className="ab-ico">⚠</span><div>{error}</div></div>}
        <button className="btn btn-primary btn-block btn-lg" disabled={!checks.terms_of_service || !checks.health_data || busy} onClick={onContinue}>{busy ? 'Saving…' : 'Agree and continue'}</button>
        <div className="consent-footer"><a onClick={onDecline}>Decline and sign out</a></div>
      </div>
    </div>
  </main>
}
