// Let the signed-in user chat with WellnessAI and reload saved messages
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../lib/api'
import { errorMessage } from '../types'
import type { ConversationData, ConversationMessage, ConversationReply } from '../types'

const messageLimit = 4000

export default function Assistant() {
  const [conversation, setConversation] = useState<ConversationData | null>(null)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [messageError, setMessageError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Load the current saved conversation when the assistant page opens
  async function loadConversation() {
    setLoading(true)
    setLoadError('')
    try {
      setConversation(await api<ConversationData>('/api/conversations/current'))
    } catch (error) {
      setLoadError(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadConversation()
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [conversation?.messages.length, sending])

  // Save the user's message and show the real provider response
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft.trim()) {
      setMessageError('Enter a message before sending.')
      return
    }
    if (draft.length > messageLimit) {
      setMessageError('Messages can contain up to 4,000 characters.')
      return
    }
    if (!conversation) return

    const pendingId = 'pending-' + Date.now()
    const pendingMessage: ConversationMessage = {
      id: pendingId,
      role: 'user',
      content: draft,
      created_at: new Date().toISOString(),
    }
    setConversation((current) => current ? { ...current, messages: [...current.messages, pendingMessage] } : current)
    setSending(true)
    setMessageError('')

    try {
      const result = await api<ConversationReply>(
        '/api/conversations/' + conversation.conversation_id + '/messages',
        { method: 'POST', body: JSON.stringify({ content: draft }), timeout: 90000 },
      )
      setConversation((current) => current ? {
        ...current,
        messages: [
          ...current.messages.filter((message) => message.id !== pendingId),
          result.user_message,
          result.assistant_message,
        ],
      } : current)
      setDraft('')
    } catch (error) {
      setMessageError(errorMessage(error))
      try {
        setConversation(await api<ConversationData>('/api/conversations/current'))
      } catch {
        setConversation((current) => current ? {
          ...current,
          messages: current.messages.filter((message) => message.id !== pendingId),
        } : current)
      }
    } finally {
      setSending(false)
    }
  }

  const messages = conversation?.messages || []

  return <>
    <header className="topbar">
      <button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => {
        const open = !sidebarOpen
        setSidebarOpen(open)
        document.getElementById('sidebar')?.classList.toggle('open', open)
      }}>☰</button>
      <div className="topbar-title">Assistant</div>
    </header>
    {sidebarOpen && <button className="drawer-backdrop" aria-label="Close menu" onClick={() => {
      setSidebarOpen(false)
      document.getElementById('sidebar')?.classList.remove('open')
    }} />}
    <main className="view assistant-view">
      <section className="assistant-thread" aria-label="Conversation with WellnessAI">
        {loading ? <div className="assistant-state" role="status">Loading your conversation…</div>
          : loadError ? <div className="assistant-state assistant-error" role="alert">
            <p>{loadError}</p>
            <button className="btn btn-ghost btn-sm" onClick={() => void loadConversation()}>Try again</button>
          </div>
            : messages.length === 0 ? <div className="assistant-state">
              <div className="assistant-empty-icon">💬</div>
              <strong>Start a conversation</strong>
              <span>Ask WellnessAI a question.</span>
            </div>
              : messages.map((message) => <article className={'assistant-message assistant-message-' + message.role} key={message.id}>
                <div className="assistant-message-heading">
                  <strong>{message.role === 'user' ? 'You' : 'WellnessAI'}</strong>
                  <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString()}</time>
                </div>
                <div className="assistant-message-content">{message.content}</div>
              </article>)}
        {sending && <div className="assistant-thinking" role="status">WellnessAI is thinking…</div>}
        <div ref={messagesEndRef} />
      </section>

      <form className="assistant-composer" onSubmit={sendMessage}>
        {messageError && <div className="assistant-form-error" role="alert">{messageError}</div>}
        <label className="assistant-composer-label" htmlFor="assistant-message">Message WellnessAI</label>
        <textarea
          id="assistant-message"
          rows={3}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            setMessageError('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          aria-describedby="assistant-message-count"
          aria-invalid={draft.length > messageLimit}
          placeholder="Write a message…"
          disabled={loading || Boolean(loadError) || !conversation}
        />
        <div className="assistant-composer-footer">
          <span id="assistant-message-count" className={draft.length > messageLimit ? 'assistant-count assistant-count-error' : 'assistant-count'}>
            {draft.length} / {messageLimit}
          </span>
          <span className="assistant-hint">Enter to send · Shift + Enter for a new line</span>
          <button className="btn btn-primary" type="submit" disabled={sending || loading || Boolean(loadError) || !conversation}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </form>
    </main>
  </>
}
