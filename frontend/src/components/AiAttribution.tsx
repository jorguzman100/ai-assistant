// Show the provider details recorded with AI-generated content
type MetadataRecord = { provider?: string; model?: string; tokens_used?: number | null; latency_ms?: number | null }
type AiMetadata = MetadataRecord & { steps?: MetadataRecord[] }

export default function AiAttribution({ metadata }: { metadata?: AiMetadata | MetadataRecord[] | null }) {
  if (!metadata) return null
  const rows = Array.isArray(metadata)
    ? metadata
    : Array.isArray((metadata as AiMetadata).steps)
      ? (metadata as AiMetadata).steps!
      : [metadata as MetadataRecord]
  const records = rows.filter((row) => row && (row.provider || row.model))
  if (!records.length) return null
  const providers = [...new Set(records.map((row) => row.provider).filter(Boolean))]
  const models = [...new Set(records.map((row) => row.model).filter(Boolean))]
  const tokenValues = records.map((row) => row.tokens_used).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  const latencyValues = records.map((row) => row.latency_ms).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  const tokens = tokenValues.length ? tokenValues.reduce((total, value) => total + value, 0).toLocaleString() : 'Not reported'
  const seconds = latencyValues.length ? `${(latencyValues.reduce((total, value) => total + value, 0) / 1000).toFixed(2)}s` : 'Not reported'

  return <p className="ai-attribution">AI Provider: {providers.join(' + ')} · AI model: {models.join(' + ')} · Tokens used: {tokens} · Time: {seconds}</p>
}
