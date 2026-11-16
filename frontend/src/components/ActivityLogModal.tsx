// Collect activity, strength, or endurance details and send the selected entry
import { useEffect, useState } from 'react'

// Format the current local time for a datetime-local input
function currentLocalDateTime() {
  const now = new Date()
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
  return now.toISOString().slice(0, 16)
}

export default function ActivityLogModal({ open, onClose, onSave }) {
  const [logType, setLogType] = useState('activity')
  const [activity, setActivity] = useState('')
  const [custom, setCustom] = useState('')
  const [intensity, setIntensity] = useState(3)
  const [duration, setDuration] = useState('')
  const [when, setWhen] = useState(currentLocalDateTime())
  const [note, setNote] = useState('')
  const [pushups, setPushups] = useState('')
  const [squats, setSquats] = useState('')
  const [run, setRun] = useState('')
  const [walk, setWalk] = useState('')
  useEffect(() => { if (open) setWhen(currentLocalDateTime()) }, [open])
  if (!open) return null

  function close() {
    setLogType('activity'); setActivity(''); setCustom(''); setIntensity(3); setDuration(''); setWhen(currentLocalDateTime()); setNote(''); setPushups(''); setSquats(''); setRun(''); setWalk('')
    onClose()
  }

  async function submit(event) {
    event.preventDefault()
    const performed_at = when ? new Date(when).toISOString() : new Date().toISOString()
    const noteValue = note || null
    try {
    if (logType === 'activity') {
      await onSave({ activity_type: activity, intensity: intensity <= 2 ? 'light' : intensity <= 3 ? 'moderate' : 'vigorous', duration_minutes: Number(duration), performed_at, note: activity === 'other' && custom.trim() ? `${custom.trim()}: ${noteValue || ''}`.trim() : noteValue })
    } else if (logType === 'strength') {
      await onSave({ activity_type: 'strength', intensity: 'moderate', duration_minutes: 30, performed_at, note: noteValue, strength_pushups: pushups !== '' ? Number(pushups) : null, strength_squats: squats !== '' ? Number(squats) : null })
    } else {
      await onSave({ activity_type: 'run', intensity: 'moderate', duration_minutes: 30, performed_at, note: noteValue, endurance_run_minutes: run !== '' ? Number(run) : null, endurance_walk_minutes: walk !== '' ? Number(walk) : null })
    }
    setLogType('activity'); setActivity(''); setCustom(''); setIntensity(3); setDuration(''); setWhen(currentLocalDateTime()); setNote(''); setPushups(''); setSquats(''); setRun(''); setWalk('')
    } catch (error) {
      return
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}><div className="modal" role="dialog" aria-modal="true"><div className="modal-header"><div className="modal-title" data-topic="activity"><span className="topic-dot" />Log activity</div><button className="icon-btn" onClick={close} aria-label="Close">✕</button></div><form className="modal-body" onSubmit={submit}><div className="field"><label>Log type</label><div className="chip-grid act-type-tabs" data-topic="activity">{[['activity', '🏃 Activity'], ['strength', '💪 Strength'], ['endurance', '🏃‍♀️ Endurance']].map(([value, label]) => <label className="chip" key={value}><input type="radio" name="act_log_type" value={value} checked={logType === value} onChange={() => setLogType(value)} /><span>{label}</span></label>)}</div></div>
    {logType === 'activity' && <><div className="field"><label>Activity type</label><div className="chip-grid" data-topic="activity">{[['walk', '🚶 Walk'], ['run', '🏃 Run'], ['cycle', '🚴 Cycle'], ['strength', '🏋️ Strength'], ['yoga', '🧘 Yoga'], ['swim', '🏊 Swim'], ['sport', '⚽ Sport'], ['other', '➕ Other']].map(([value, label]) => <label className="chip" key={value}><input type="radio" name="act_type" checked={activity === value} onChange={() => setActivity(value)} required /><span>{label}</span></label>)}</div>{activity === 'other' && <input style={{ marginTop: 8 }} value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="Specify other activity…" />}</div><div className="field"><label>Intensity</label><div className="intensity-wrap"><input type="range" min="1" max="5" value={intensity} onChange={(event) => setIntensity(Number(event.target.value))} /><div className="intensity-labels">{[1, 2, 3, 4, 5].map((value) => <span className={intensity === value ? 'active' : ''} key={value}>{value}{value === 1 ? ' · Light' : value === 3 ? ' · Moderate' : value === 5 ? ' · Vigorous' : ''}</span>)}</div></div></div><div className="field-row"><div className="field"><label>Duration (minutes)</label><input type="number" min="1" max="600" value={duration} onChange={(event) => setDuration(event.target.value)} placeholder="45" required /></div><div className="field"><label>When</label><input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></div></div><div className="field"><label>Note (optional)</label><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Morning walk with the dog" /></div></>}
    {logType === 'strength' && <><div className="field-row"><div className="field"><label>Pushups in a row</label><input type="number" min="0" value={pushups} onChange={(event) => setPushups(event.target.value)} placeholder="10" /></div><div className="field"><label>Squats in a row</label><input type="number" min="0" value={squats} onChange={(event) => setSquats(event.target.value)} placeholder="15" /></div></div><div className="field"><label>When</label><input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></div><div className="field"><label>Note (optional)</label><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Bodyweight circuit" /></div></>}
    {logType === 'endurance' && <><div className="field-row"><div className="field"><label>Can run (min)</label><input type="number" min="0" value={run} onChange={(event) => setRun(event.target.value)} placeholder="20" /></div><div className="field"><label>Can walk (min)</label><input type="number" min="0" value={walk} onChange={(event) => setWalk(event.target.value)} placeholder="45" /></div></div><div className="field"><label>When</label><input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></div><div className="field"><label>Note (optional)</label><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Morning jog" /></div></>}
    <div className="modal-footer"><button type="button" className="btn btn-ghost" onClick={close}>Cancel</button><button type="submit" className="btn btn-primary">Save entry</button></div></form></div></div>
}
