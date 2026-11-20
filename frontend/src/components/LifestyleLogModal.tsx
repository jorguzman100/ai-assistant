// Record one sleep, meditation, water, or outdoor habit entry
import { useState } from 'react'
import type { FormEvent } from 'react'
import type { LogModalProps } from '../types'

const habitTypes = [['sleep_hours', '😴 Sleep', 'hours', '0.5', '8'], ['water_glasses', '💧 Water', 'glasses', '1', '8'], ['outdoor_minutes', '🌳 Outdoors / Walking', 'minutes', '1', '30'], ['meditation_minutes', '🧘 Meditation', 'minutes', '1', '15']]

export default function LifestyleLogModal({ open, onClose, onSave }: LogModalProps) {
  const [type, setType] = useState('')
  const [custom, setCustom] = useState('')
  const [value, setValue] = useState('')
  const [unit, setUnit] = useState('hours')
  const [note, setNote] = useState('')
  if (!open) return null

  function close() { setType(''); setCustom(''); setValue(''); setUnit('hours'); setNote(''); onClose() }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const noteValue = note || null
    try {
      await onSave({ habit_type: type, value: Number(value), unit, note: noteValue })
      setType(''); setCustom(''); setValue(''); setUnit('hours'); setNote('')
    } catch (error) {
      return
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}><div className="modal" role="dialog" aria-modal="true"><div className="modal-header"><div className="modal-title" data-topic="lifestyle"><span className="topic-dot" />Log lifestyle habit</div><button className="icon-btn" onClick={close} aria-label="Close">✕</button></div><form className="modal-body" onSubmit={submit}><div className="field"><label>Habit</label><div className="chip-grid" data-topic="lifestyle">{habitTypes.map(([key, label]) => <label className="chip" key={key}><input type="radio" name="hab_type" value={key} checked={type === key} onChange={() => { setType(key); setUnit(habitTypes.find((item) => item[0] === key)?.[2] || 'hours') }} required /><span>{label}</span></label>)}</div><div className="muted">Recommended daily targets: Sleep 8 hours · Water 8 glasses · Outdoors/Walking 60 minutes · Meditation 15 minutes</div></div><div className="field-row"><div className="field"><label>Value</label><input type="number" step={habitTypes.find((item) => item[0] === type)?.[3] || '1'} value={value} onChange={(event) => setValue(event.target.value)} placeholder={habitTypes.find((item) => item[0] === type)?.[4] || ''} required /></div><div className="field"><label>Unit</label><select value={unit} onChange={(event) => setUnit(event.target.value)}><option value="hours">hours</option><option value="minutes">minutes</option><option value="glasses">glasses</option></select></div></div><div className="field"><label>Note (optional)</label><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Slept well, felt rested" /></div><div className="modal-footer"><button type="button" className="btn btn-ghost" onClick={close}>Cancel</button><button type="submit" className="btn btn-primary">Save entry</button></div></form></div></div>
}
