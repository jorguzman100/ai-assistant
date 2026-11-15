// Show the temporary dashboard until the next slice builds the real page
export default function Dashboard({ user, onSignOut }) {
  return <main className="app-shell" style={{ minHeight: '100vh', padding: 40 }}>
    <div className="brand"><div className="brand-mark">W</div><div className="brand-name">WellnessAI</div></div>
    <section className="surface" style={{ maxWidth: 640, margin: '80px auto', padding: 32 }}>
      <h1>Dashboard coming in Slice 3</h1>
      <p>Welcome, {user.display_name || user.email}</p>
      <button className="btn btn-ghost" onClick={onSignOut}>Sign out</button>
    </section>
  </main>
}
