// Record one sleep, meditation, water, or outdoor habit entry
import { useEffect, useState } from 'react'

// Format the current local time for a datetime-local input
function currentLocalDateTime() {
  const now = new Date()
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
  return now.toISOString().slice(0, 16)
}

const habitTypes = [['sleep_hours', '😴 Sleep', 'hours', '0.5', '7.5'], ['meditation_minutes', '🧘 Meditation', 'minutes', '1', '10'], ['water_glasses', '💧 Water', 'glasses', '1', '8'], ['outdoor_minutes', '🌳 Outdoors', 'minutes', '5', '45'], ['walking_minutes', '🚶 Walking', 'minutes', '5', '30'], ['calm_minutes', '🧘 Calm', 'minutes', '1', '10'], ['other', '➕ Other', 'minutes', '1', '30']]

export default function LifestyleLogModal({ open, onClose, onSave }) {
  const [type, setType] = useState('')
  const [custom, setCustom] = useState('')
  const [value, setValue] = useState('')
  const [unit, setUnit] = useState('hours')
  const [when, setWhen] = useState(currentLocalDateTime())
  const [note, setNote] = useState('')
  useEffect(() => { if (open) setWhen(currentLocalDateTime()) }, [open])
  if (!open) return null

  function close() { setType(''); setCustom(''); setValue(''); setUnit('hours'); setWhen(currentLocalDateTime()); setNote(''); onClose() }

  async function submit(event) {
    event.preventDefault()
    const noteValue = note || null
    try {
      await onSave({ habit_type: type === 'other' ? 'other' : type, custom_habit: type === 'other' ? custom.trim() || null : null, value: Number(value), unit, logged_at: when ? new Date(when).toISOString() : new Date().toISOString(), note: noteValue })
      setType(''); setCustom(''); setValue(''); setUnit('hours'); setWhen(currentLocalDateTime()); setNote('')
    } catch (error) {
      return
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}><div className="modal" role="dialog" aria-modal="true"><div className="modal-header"><div className="modal-title" data-topic="lifestyle"><span className="topic-dot" />Log lifestyle habit</div><button className="icon-btn" onClick={close} aria-label="Close">✕</button></div><form className="modal-body" onSubmit={submit}><div className="field"><label>Habit</label><div className="chip-grid" data-topic="lifestyle">{habitTypes.map(([key, label]) => <label className="chip" key={key}><input type="radio" name="hab_type" value={key} checked={type === key} onChange={() => { setType(key); setUnit(habitTypes.find((item) => item[0] === key)[2]) }} required /><span>{label}</span></label>)}</div>{type === 'other' && <input style={{ marginTop: 8 }} value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="Specify other habit…" />}</div><div className="field-row"><div className="field"><label>Value</label><input type="number" step={habitTypes.find((item) => item[0] === type)?.[3] || '1'} value={value} onChange={(event) => setValue(event.target.value)} placeholder={habitTypes.find((item) => item[0] === type)?.[4] || '7.5'} required /></div><div className="field"><label>Unit</label><select value={unit} onChange={(event) => setUnit(event.target.value)}><option value="hours">hours</option><option value="minutes">minutes</option><option value="glasses">glasses</option></select></div></div><div className="field"><label>When</label><input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} required /></div><div className="field"><label>Note (optional)</label><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Slept well, felt rested" /></div><div className="modal-footer"><button type="button" className="btn btn-ghost" onClick={close}>Cancel</button><button type="submit" className="btn btn-primary">Save entry</button></div></form></div></div>
}
