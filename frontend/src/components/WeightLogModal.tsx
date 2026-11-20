// Save a normalized weight measurement from the dashboard
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { WeightLogModalProps } from '../types'

export default function WeightLogModal({ open, unit, onClose, onSave }: WeightLogModalProps) {
  const [weight, setWeight] = useState('')
  const [displayUnit, setDisplayUnit] = useState(unit)
  const [note, setNote] = useState('')
  useEffect(() => { setDisplayUnit(unit) }, [unit])
  if (!open) return null

  function close() { setWeight(''); setNote(''); setDisplayUnit(unit); onClose() }

  function changeUnit(nextUnit: WeightLogModalProps['unit']) {
    if (weight) {
      const value = Number(weight)
      setWeight((nextUnit === 'imperial' ? value * 2.20462 : value / 2.20462).toFixed(1))
    }
    setDisplayUnit(nextUnit)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    let value = Number(weight)
    if (displayUnit === 'imperial') value /= 2.20462
    try {
      await onSave({ weight_kg: value, note: note || null })
      setWeight(''); setNote(''); setDisplayUnit(unit)
    } catch (error) {
      return
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}><div className="modal" role="dialog" aria-modal="true"><div className="modal-header"><div className="modal-title" data-topic="bmi"><span className="topic-dot" />Log weight</div><button className="icon-btn" onClick={close} aria-label="Close">✕</button></div><form className="modal-body" onSubmit={submit}><div className="unit-toggle"><button type="button" className={displayUnit === 'metric' ? 'active' : ''} onClick={() => changeUnit('metric')}>Metric</button><button type="button" className={displayUnit === 'imperial' ? 'active' : ''} onClick={() => changeUnit('imperial')}>Imperial</button></div><div className="field"><label>Weight ({displayUnit === 'metric' ? 'kg' : 'lbs'})</label><input type="number" step="0.1" value={weight} onChange={(event) => setWeight(event.target.value)} placeholder="70.0" required /></div><div className="field"><label>Note (optional)</label><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Morning weigh-in, fasted" /></div><div className="modal-footer"><button type="button" className="btn btn-ghost" onClick={close}>Cancel</button><button type="submit" className="btn btn-primary">Save entry</button></div></form></div></div>
}
