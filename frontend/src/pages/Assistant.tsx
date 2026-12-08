// Let the signed-in user chat with WellnessAI and reload saved messages
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api, apiStream } from '../lib/api'
import { errorMessage } from '../types'
import type { AssistantChartDataset, AssistantChartPoint, AssistantChartType, AssistantTopic, ConversationData, ConversationMessage, ConversationPresentation, ConversationReply, ConversationVisualization } from '../types'

const messageLimit = 4000

type ProviderProgress = {
  state: 'trying' | 'switching' | 'complete' | 'failed'
  provider: string
  model: string
  reason?: string
  next_provider?: string | null
  next_model?: string | null
}

type ProviderStep = {
  provider: string
  model: string
  state: 'waiting' | 'working' | 'failed'
  reason?: string
}

function providerFailureText(reason?: string) {
  if (reason === 'rate_limited') return 'returned an upstream rate limit (HTTP 429)'
  if (reason === 'request_rejected') return 'rejected the request (HTTP 400)'
  if (reason === 'timeout') return 'timed out'
  if (reason === 'connection') return 'could not connect'
  if (reason === 'invalid_response') return 'returned an invalid response'
  return 'could not complete the request'
}

// Turn the AI-provided topic into an existing theme class
function topicAccentClass(topic: AssistantTopic | null | undefined): string {
  if (topic === 'bmi_weight') return 'assistant-topic-weight'
  if (topic === 'activity') return 'assistant-topic-activity'
  if (topic === 'progress') return 'assistant-topic-progress'
  if (topic === 'habits') return 'assistant-topic-habits'
  if (topic === 'nutrition') return 'assistant-topic-nutrition'
  return ''
}

// Render common Markdown as React elements so assistant text stays safe and readable
function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+?\*\*|__[^_]+?__|\*[^*\n]+?\*|_[^_\n]+?_)/g)
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={key}>{part.slice(2, -2)}</strong>
    if (part.startsWith('__') && part.endsWith('__')) return <strong key={key}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`')) return <code className="assistant-inline-code" key={key}>{part.slice(1, -1)}</code>
    if (part.startsWith('*') && part.endsWith('*')) return <em key={key}>{part.slice(1, -1)}</em>
    if (part.startsWith('_') && part.endsWith('_')) return <em key={key}>{part.slice(1, -1)}</em>
    return part
  })
}

// Split table cells without interpreting the cell text as HTML
function markdownTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

// Check for the dash row that separates a Markdown table header from its rows
function isMarkdownTableSeparator(line: string): boolean {
  const cells = markdownTableCells(line)
  return line.includes('|') && cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

// Find common block starts while collecting ordinary paragraph lines
function isMarkdownBlockStart(lines: string[], index: number): boolean {
  const line = lines[index]
  return /^\s*```/.test(line)
    || /^\s{0,3}#{1,6}\s+/.test(line)
    || /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)
    || /^\s*(?:\*{3,}|-{3,}|_{3,})\s*$/.test(line)
    || Boolean(lines[index + 1] && isMarkdownTableSeparator(lines[index + 1]) && line.includes('|'))
}

// Render assistant paragraphs, lists, tables, headings, and code blocks
function renderAssistantContent(content: string, presentation: ConversationPresentation | null) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  const responseTopicClass = topicAccentClass(presentation?.topic)
  const blocks: ReactNode[] = []
  let tableIndex = 0
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index += 1
      continue
    }

    if (/^\s*```/.test(line)) {
      const codeLines: string[] = []
      index += 1
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        codeLines.push(lines[index])
        index += 1
      }
      if (index < lines.length) index += 1
      blocks.push(<pre className="assistant-code-block" key={`code-${blocks.length}`}><code>{codeLines.join('\n')}</code></pre>)
      continue
    }

    if (index + 1 < lines.length && line.includes('|') && isMarkdownTableSeparator(lines[index + 1])) {
      const currentTableIndex = tableIndex
      tableIndex += 1
      const headers = markdownTableCells(line)
      const rows: string[][] = []
      index += 2
      while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
        rows.push(markdownTableCells(lines[index]))
        index += 1
      }
      blocks.push(
        <div className="assistant-table-wrap" key={`table-${blocks.length}`}>
          <table>
            <thead><tr>{headers.map((cell, cellIndex) => <th key={`head-${cellIndex}`}>{renderInlineMarkdown(cell, `table-head-${blocks.length}-${cellIndex}`)}</th>)}</tr></thead>
            <tbody>{rows.map((row, rowIndex) => <tr key={`row-${rowIndex}`}>
              {headers.map((_, cellIndex) => {
                const rowTopic = presentation?.table_topics.find((item) => item.table_index === currentTableIndex && item.row_index === rowIndex && item.topic_column === cellIndex)
                const topicClass = topicAccentClass(rowTopic?.topic)
                return <td className={topicClass || undefined} key={`cell-${cellIndex}`}>{renderInlineMarkdown(row[cellIndex] || '', `table-cell-${blocks.length}-${rowIndex}-${cellIndex}`)}</td>
              })}
            </tr>)}</tbody>
          </table>
        </div>,
      )
      continue
    }

    const heading = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/)
    if (heading) {
      const headingClass = responseTopicClass
      blocks.push(<h3 className={headingClass || undefined} key={`heading-${blocks.length}`}>{renderInlineMarkdown(heading[1], `heading-${blocks.length}`)}</h3>)
      index += 1
      continue
    }

    if (/^\s*(?:\*{3,}|-{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={`rule-${blocks.length}`} />)
      index += 1
      continue
    }

    const firstListItem = line.match(/^\s*(?:([-*+])|(\d+[.)]))\s+(.+)$/)
    if (firstListItem) {
      const ordered = Boolean(firstListItem[2])
      const items: string[] = []
      while (index < lines.length) {
        const item = lines[index].match(/^\s*(?:([-*+])|(\d+[.)]))\s+(.+)$/)
        if (!item || Boolean(item[2]) !== ordered) break
        items.push(item[3])
        index += 1
      }
      const listItems = items.map((item, itemIndex) => <li key={`item-${itemIndex}`}>{renderInlineMarkdown(item, `list-${blocks.length}-${itemIndex}`)}</li>)
      blocks.push(ordered
        ? <ol key={`list-${blocks.length}`}>{listItems}</ol>
        : <ul key={`list-${blocks.length}`}>{listItems}</ul>)
      continue
    }

    const paragraph: string[] = []
    while (index < lines.length && lines[index].trim() && (paragraph.length === 0 || !isMarkdownBlockStart(lines, index))) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    const paragraphText = paragraph.join(' ')
    const standaloneTitle = paragraphText.match(/^\*\*(.+)\*\*$|^__(.+)__$/)
    const titleText = standaloneTitle?.[1] || standaloneTitle?.[2]
    if (titleText) {
      const titleClass = responseTopicClass
      blocks.push(<h3 className={titleClass || undefined} key={`heading-${blocks.length}`}>{renderInlineMarkdown(titleText, `heading-${blocks.length}`)}</h3>)
    } else {
      blocks.push(<p key={`paragraph-${blocks.length}`}>{renderInlineMarkdown(paragraphText, `paragraph-${blocks.length}`)}</p>)
    }
  }

  return <div className="assistant-formatted">{blocks}</div>
}


type AssistantChartInstance = { destroy: () => void }
type AssistantChartConstructor = new (canvas: HTMLCanvasElement, config: Record<string, unknown>) => AssistantChartInstance

let assistantChartPromise: Promise<AssistantChartConstructor | null> | null = null

function currentAssistantChartLibrary(): AssistantChartConstructor | null {
  return (window as Window & { Chart?: AssistantChartConstructor }).Chart || null
}

// Load the same Chart.js browser build already used by the progress page
function loadAssistantChartLibrary(): Promise<AssistantChartConstructor | null> {
  const loaded = currentAssistantChartLibrary()
  if (loaded) return Promise.resolve(loaded)
  if (assistantChartPromise) return assistantChartPromise

  assistantChartPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src*="chart.umd.min.js"]')
    const script = existing || document.createElement('script')
    script.addEventListener('load', () => resolve(currentAssistantChartLibrary()), { once: true })
    script.addEventListener('error', () => resolve(null), { once: true })
    if (!existing) {
      script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js'
      document.head.appendChild(script)
    }
  })
  return assistantChartPromise
}

function isAssistantChartColor(value: unknown): value is string {
  return typeof value === 'string' && (/^#[0-9a-f]{3,8}$/i.test(value) || /^rgba?\([0-9.,%\s]+\)$/i.test(value))
}

function isAssistantChartPoint(value: unknown, type: AssistantChartType): value is AssistantChartPoint {
  if (value === null || (typeof value === 'number' && Number.isFinite(value))) return true
  if (!value || typeof value !== 'object' || (type !== 'scatter' && type !== 'bubble')) return false
  const point = value as Record<string, unknown>
  return Number.isFinite(point.x) && Number.isFinite(point.y)
    && (type !== 'bubble' || (typeof point.r === 'number' && Number.isFinite(point.r) && point.r > 0))
}

// Check saved presentation metadata before passing values to Chart.js
function isAssistantVisualization(value: unknown): value is ConversationVisualization {
  if (!value || typeof value !== 'object') return false
  const chart = value as Record<string, unknown>
  const chartTypes: AssistantChartType[] = ['line', 'bar', 'pie', 'doughnut', 'polarArea', 'radar', 'scatter', 'bubble']
  if (!chartTypes.includes(chart.type as AssistantChartType) || typeof chart.title !== 'string' || typeof chart.timeframe !== 'string' || typeof chart.summary !== 'string') return false
  if (!Array.isArray(chart.labels) || chart.labels.some((label) => typeof label !== 'string')) return false
  if (!Array.isArray(chart.datasets) || chart.datasets.length === 0 || !Array.isArray(chart.axes)) return false
  return chart.datasets.every((dataset) => {
    if (!dataset || typeof dataset !== 'object') return false
    const item = dataset as Record<string, unknown>
    const colors = Array.isArray(item.backgroundColor) ? item.backgroundColor : [item.backgroundColor]
    const borders = item.borderColor == null ? [] : Array.isArray(item.borderColor) ? item.borderColor : [item.borderColor]
    return typeof item.label === 'string' && Array.isArray(item.data)
      && item.data.every((point) => isAssistantChartPoint(point, chart.type as AssistantChartType))
      && colors.length > 0 && colors.every(isAssistantChartColor)
      && borders.every(isAssistantChartColor)
  }) && chart.axes.every((axis) => Boolean(axis && typeof axis.id === 'string' && typeof axis.label === 'string'))
}

function assistantChartTooltipLabel(context: Record<string, any>): string {
  const dataset = context.dataset as AssistantChartDataset & { bubble_label?: string }
  const value = context.raw as Record<string, unknown> | number | null
  if (value && typeof value === 'object') {
    const xLabel = context.chart.options.scales?.x?.title?.text || 'X'
    const yLabel = context.chart.options.scales?.y?.title?.text || 'Y'
    const date = typeof value.date === 'string' ? ` · ${value.date}` : ''
    const extra = typeof value.wellness_score === 'number'
      ? ` · Wellness score ${value.wellness_score}%`
      : typeof value.bubble_value === 'number' ? ` · ${dataset.bubble_label} ${value.bubble_value}` : ''
    return `${xLabel}: ${value.x}; ${yLabel}: ${value.y}${date}${extra}`
  }
  return `${dataset.label}: ${value ?? ''} ${dataset.unit || ''}`.trim()
}

function AssistantVisualization({ value }: { value: unknown }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [Chart, setChart] = useState<AssistantChartConstructor | null>(null)
  const [chartError, setChartError] = useState(false)
  const visualization = isAssistantVisualization(value) ? value : null

  useEffect(() => {
    let active = true
    void loadAssistantChartLibrary().then((constructor) => {
      if (!active) return
      setChart(() => constructor)
      setChartError(!constructor)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!Chart || !canvas || !visualization) return

    const styles = getComputedStyle(document.body)
    const textColor = styles.getPropertyValue('--text').trim() || '#e5e7eb'
    const gridColor = styles.getPropertyValue('--border').trim() || 'rgba(148,163,184,.25)'
    const datasets = visualization.datasets.map((dataset) => ({ ...dataset }))
    const options: Record<string, unknown> = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: datasets.length > 1 || ['pie', 'doughnut', 'polarArea'].includes(visualization.type), position: 'bottom', labels: { color: textColor } },
        tooltip: { callbacks: { label: assistantChartTooltipLabel } },
      },
    }

    if (visualization.type === 'radar') {
      options.scales = { r: { min: 0, max: 100, ticks: { color: textColor, backdropColor: 'transparent' }, grid: { color: gridColor }, pointLabels: { color: textColor } } }
    } else if (visualization.type === 'scatter' || visualization.type === 'bubble') {
      const xAxis = visualization.axes.find((axis) => axis.id === 'x')
      const yAxis = visualization.axes.find((axis) => axis.id === 'y')
      options.scales = {
        x: { type: 'linear', title: { display: true, text: xAxis?.label || 'Saved value', color: textColor }, ticks: { color: textColor }, grid: { color: gridColor } },
        y: { title: { display: true, text: yAxis?.label || 'Saved value', color: textColor }, ticks: { color: textColor }, grid: { color: gridColor } },
      }
    } else if (visualization.type === 'line' || visualization.type === 'bar') {
      const axes = visualization.axes.length ? visualization.axes : [{ id: 'y', label: '' }]
      options.scales = {
        x: { ticks: { color: textColor }, grid: { color: gridColor } },
        ...Object.fromEntries(axes.map((axis, index) => [axis.id, {
          type: 'linear', position: index === 0 ? 'left' : 'right',
          title: { display: Boolean(axis.label), text: axis.label, color: textColor },
          ticks: { color: textColor }, grid: { color: gridColor, drawOnChartArea: index === 0 },
        }])),
      }
    }

    const instance = new Chart(canvas, {
      type: visualization.type,
      data: { labels: visualization.labels, datasets },
      options,
    })
    return () => instance.destroy()
  }, [Chart, visualization])

  if (!visualization) return null
  return <section className="assistant-visualization" aria-label={`${visualization.title}, ${visualization.timeframe}`} data-visualization-type={visualization.type}>
    <div className="assistant-visualization-heading"><h4>{visualization.title}</h4><span className="assistant-visualization-timeframe">{visualization.timeframe}</span></div>
    <p>{visualization.summary}</p>
    {chartError ? <div className="assistant-visualization-error" role="status">The chart could not be loaded.</div>
      : <div className="chart-wrap tall"><canvas ref={canvasRef} role="img" aria-label={`${visualization.title}. ${visualization.timeframe}. ${visualization.summary}`} /></div>}
  </section>
}

export default function Assistant() {
  const [conversation, setConversation] = useState<ConversationData | null>(null)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [providerProgress, setProviderProgress] = useState<ProviderProgress | null>(null)
  const [providerSteps, setProviderSteps] = useState<ProviderStep[]>([])
  const [loadError, setLoadError] = useState('')
  const [messageError, setMessageError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const sendingRef = useRef(false)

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
  }, [conversation?.messages.length, sending, providerSteps.length])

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
    if (!conversation || sendingRef.current) return

    sendingRef.current = true
    const content = draft
    const pendingId = 'pending-' + Date.now()
    const pendingMessage: ConversationMessage = {
      id: pendingId,
      role: 'user',
      content,
      presentation_metadata: null,
      created_at: new Date().toISOString(),
    }
    setConversation((current) => current ? { ...current, messages: [...current.messages, pendingMessage] } : current)
    setDraft('')
    setSending(true)
    setMessageError('')

    const streamResult: { reply: ConversationReply | null; error: string } = { reply: null, error: '' }
    setProviderProgress(null)
    setProviderSteps([])

    try {
      await apiStream(
        '/api/conversations/' + conversation.conversation_id + '/messages',
        { method: 'POST', body: JSON.stringify({ content }), timeout: 600000 },
        (event, data) => {
          if (event === 'progress') {
            const progress = data as ProviderProgress
            setProviderProgress(progress)
            setProviderSteps((current) => {
              if (progress.state === 'trying') {
                const last = current[current.length - 1]
                if (last?.provider === progress.provider && last.model === progress.model) {
                  return current.map((step, index) => index === current.length - 1 ? { ...step, state: 'working' } : step)
                }
                return [...current, { provider: progress.provider, model: progress.model, state: 'working' }]
              }
              if (progress.state === 'switching' || progress.state === 'failed') {
                const failedSteps = current.map((step) => step.provider === progress.provider && step.model === progress.model
                  ? { ...step, state: 'failed' as const, reason: progress.reason }
                  : step)
                if (progress.next_provider && progress.next_model) {
                  return [...failedSteps, { provider: progress.next_provider, model: progress.next_model, state: 'waiting' }]
                }
                return failedSteps
              }
              return current
            })
          }
          if (event === 'result') streamResult.reply = data as ConversationReply
          if (event === 'error') streamResult.error = typeof data.detail === 'string' ? data.detail : 'The assistant is temporarily unavailable.'
        },
      )
      if (!streamResult.reply) throw new Error(streamResult.error || 'The assistant did not return a response. Please try again.')
      const result = streamResult.reply
      setConversation((current) => current ? {
        ...current,
        metadata: result.metadata,
        messages: [
          ...current.messages.filter((message) => message.id !== pendingId),
          result.user_message,
          result.assistant_message,
        ],
      } : current)
      setProviderProgress(null)
      setProviderSteps([])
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
      sendingRef.current = false
      setSending(false)
    }
  }

  const messages = conversation?.messages || []
  const metadata = conversation?.metadata
  const hasAssistantMessage = messages.some((message) => message.role === 'assistant')
  const responseTime = metadata?.response_time_ms == null
    ? 'Time unavailable'
    : metadata.response_time_ms < 1000
      ? `${metadata.response_time_ms} ms`
      : `${(metadata.response_time_ms / 1000).toFixed(1)} s`
  const totalTokens = metadata?.total_tokens == null
    ? 'Total tokens unavailable'
    : `Total ${metadata.total_tokens.toLocaleString()} tokens`
  const switchingProvider = providerProgress?.state === 'switching' && providerProgress.next_provider && providerProgress.next_model
  const shownProvider = switchingProvider ? providerProgress.next_provider : providerProgress?.provider
  const shownModel = switchingProvider ? providerProgress.next_model : providerProgress?.model
  const providerStatusTitle = !providerProgress
    ? 'Preparing your request'
    : providerProgress.state === 'switching'
      ? `Switching to ${shownProvider}`
      : providerProgress.state === 'failed'
        ? 'No provider completed this reply'
        : providerProgress.state === 'complete'
          ? 'Finishing your reply'
          : `Contacting ${shownProvider}`

  return <>
    <header className="topbar">
      <button className="icon-btn" id="menu-toggle" aria-label="Toggle menu" onClick={() => {
        const open = !sidebarOpen
        setSidebarOpen(open)
        document.getElementById('sidebar')?.classList.toggle('open', open)
      }}>☰</button>
      <div className="topbar-title">Assistant</div>
      <div className="assistant-ai-metadata" aria-label="Latest AI response details">
        {loading
          ? <span>Loading response details…</span>
          : loadError
            ? <span>Response details unavailable</span>
            : metadata
            ? <><span>Provider {metadata.provider}</span><span>Model {metadata.model}</span><span>Response {responseTime}</span><span>{totalTokens}</span></>
          : <span>{hasAssistantMessage ? 'Details unavailable for earlier replies' : 'No AI response yet'}</span>}
      </div>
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
              : messages.map((message) => {
                const topicClass = message.role === 'assistant' ? topicAccentClass(message.presentation_metadata?.topic) : ''
                return <article className={`assistant-message assistant-message-${message.role}${topicClass ? ` ${topicClass}` : ''}`} key={message.id}>
                  <div className="assistant-message-heading">
                    <strong>{message.role === 'user' ? 'You' : 'WellnessAI'}</strong>
                    <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString()}</time>
                  </div>
                  <div className="assistant-message-content">
                    {message.role === 'assistant' ? <>
                      {renderAssistantContent(message.content, message.presentation_metadata)}
                      {message.presentation_metadata?.visualization && <AssistantVisualization value={message.presentation_metadata.visualization} />}
                    </> : message.content}
                  </div>
                </article>
              })}
        {sending && <section className="assistant-provider-status" role="status" aria-live="polite">
          <div className="assistant-provider-status-head">
            <span className="assistant-provider-orb" aria-hidden="true" />
            <div className="assistant-provider-status-copy">
              <strong>{providerStatusTitle}</strong>
              <span>{providerProgress ? `${shownProvider} · ${shownModel}` : 'Checking your shared data securely'}</span>
            </div>
            <span className="assistant-provider-live">{providerProgress?.state === 'failed' ? 'PAUSED' : 'LIVE'}</span>
          </div>
          {providerSteps.length > 0 && <div className="assistant-provider-steps" aria-label="Provider attempts">
            {providerSteps.map((step, index) => <span className={`assistant-provider-step assistant-provider-step-${step.state}`} key={`${step.provider}-${step.model}-${index}`}>
              <span className="assistant-provider-step-mark" aria-hidden="true">{step.state === 'failed' ? '×' : step.state === 'working' ? '●' : '·'}</span>
              <span className="assistant-provider-step-copy"><strong>{step.provider}</strong><small>{step.model}</small></span>
            </span>)}
          </div>}
          {providerSteps.some((step) => step.state === 'failed') && <p className="assistant-provider-note">
            {providerSteps.filter((step) => step.state === 'failed').slice(-1).map((step) => `${step.provider} (${step.model}) ${providerFailureText(step.reason)}; ${providerProgress?.provider === step.provider ? 'waiting for another provider' : `now trying ${shownProvider || 'the next provider'}`}.`)}
          </p>}
        </section>}
        {!sending && providerProgress?.state === 'failed' && <section className="assistant-provider-status assistant-provider-status-failed" role="status">
          <div className="assistant-provider-status-head">
            <span className="assistant-provider-orb assistant-provider-orb-failed" aria-hidden="true" />
            <div className="assistant-provider-status-copy">
              <strong>No AI provider completed this reply</strong>
              <span>Last attempt: {providerProgress.provider} · {providerProgress.model}</span>
            </div>
            <span className="assistant-provider-live assistant-provider-live-failed">FAILED</span>
          </div>
          {providerSteps.filter((step) => step.state === 'failed').map((step, index) => <p className="assistant-provider-note" key={`${step.provider}-${index}`}>
            {step.provider} ({step.model}) {providerFailureText(step.reason)}.
          </p>)}
        </section>}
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
          disabled={sending || loading || Boolean(loadError) || !conversation}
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
