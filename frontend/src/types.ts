// Keep shared screen and API types in one small place
import type { Dispatch, SetStateAction } from 'react'

// API response fields vary by route, so keep the loose shape at the network boundary
export type ApiObject = Record<string, any>

export type UnitPreference = 'metric' | 'imperial'
export type PageName = 'onboarding' | 'dashboard' | 'assistant' | 'progress' | 'recipes' | 'meal_planner' | 'health_profile' | 'history' | 'settings' | 'export'

export interface AppUser {
  id: string
  email: string
  display_name: string | null
  email_verified: boolean
  totp_enabled: boolean
}

export type ConversationRole = 'user' | 'assistant'

export type AssistantTopic = 'bmi_weight' | 'activity' | 'progress' | 'habits' | 'nutrition'

export interface ConversationTableTopic {
  table_index: number
  row_index: number
  topic_column: number
  topic: AssistantTopic
}

export type AssistantChartType = 'line' | 'bar' | 'pie' | 'doughnut' | 'polarArea' | 'radar' | 'scatter' | 'bubble'
export type AssistantChartPoint = number | null | { x: number; y: number; r?: number; date?: string; wellness_score?: number; bubble_value?: number }

export interface AssistantChartDataset {
  label: string
  data: AssistantChartPoint[]
  backgroundColor: string | string[]
  borderColor?: string | string[]
  yAxisID?: string
  unit?: string
  bubble_label?: string
}

export interface ConversationVisualization {
  type: AssistantChartType
  title: string
  timeframe: string
  summary: string
  labels: string[]
  datasets: AssistantChartDataset[]
  axes: Array<{ id: string; label: string }>
}

export interface ConversationPresentation {
  topic: AssistantTopic | null
  table_topics: ConversationTableTopic[]
  visualization?: ConversationVisualization
}

export interface ConversationMessage {
  id: string
  role: ConversationRole
  content: string
  presentation_metadata: ConversationPresentation | null
  created_at: string
}

export interface ConversationMetadata {
  provider: string
  model: string
  response_time_ms: number | null
  total_tokens: number | null
}

export interface ConversationData {
  conversation_id: string
  messages: ConversationMessage[]
  metadata: ConversationMetadata | null
}

export interface ConversationReply {
  conversation_id: string
  user_message: ConversationMessage
  assistant_message: ConversationMessage
  metadata: ConversationMetadata
}

export interface SessionData {
  access_token: string
  refresh_token: string
  token_type: string
  expires_in: number
  user: AppUser
}

export interface ConsentChoices {
  terms_of_service: boolean
  health_data: boolean
  ai_processing: boolean
}

export interface GoalProgress extends ApiObject {
  key: string
  label: string
  progress: number
  parts: ApiObject[]
  segments: number[]
  milestones_reached: number
  milestones_total: number
}

export interface DashboardData extends ApiObject {
  unit_preference?: UnitPreference
  profile?: ApiObject
  latest_metric?: ApiObject
  previous_metric?: ApiObject
  activity_logs?: ApiObject[]
  goal_progress?: GoalProgress[]
  achievements?: ApiObject[]
  insights?: ApiObject[]
  recommendations?: ApiObject[]
}

export interface ProgressData extends ApiObject {
  unit_preference?: UnitPreference
  profile?: ApiObject
  metrics: ApiObject[]
  activities: ApiObject[]
  habits: ApiObject[]
  goals: ApiObject[]
  profile_history: ApiObject[]
  goal_milestone_statuses?: ApiObject
  recommendations?: ApiObject[]
}

export interface HistoryData extends ApiObject {
  unit_preference?: UnitPreference
  events?: ApiObject[]
}

export interface AuthValues {
  name: string
  email: string
  password: string
  confirm: string
  totp: string
  remember: boolean
  enableTotp: boolean
}

export interface AuthErrors {
  name?: string
  email?: string
  password?: string
  confirm?: string
  totp?: string
  remember?: string
  enableTotp?: string
}

export interface ProfileForm extends ApiObject {
  targets: Record<string, number | string>
  enabled: Record<string, boolean>
}

export type ChangeConsentChecks = Dispatch<SetStateAction<ConsentChoices>>
export type SaveLog = (body: ApiObject) => Promise<void>
export type MarkDataChanged = () => void
export type NavigateToPage = (page: PageName, section?: string) => void

export interface AuthProps { onAuthenticated: (user: AppUser) => void }
export interface OnboardingProps { onComplete: () => void; onSignOut: () => void | Promise<void> }
export interface DashboardProps {
  user: AppUser
  dataVersion: number
  onDataChanged?: MarkDataChanged
  onNavigate?: NavigateToPage
}
export interface HealthProfileProps {
  user: AppUser
  onDataChanged?: MarkDataChanged
  onNavigate?: (page: PageName) => void
  profileSection: string
}
export interface HistoryProps { dataVersion: number; onNavigate?: (page: PageName) => void; onDataChanged?: MarkDataChanged }
export interface ProgressProps { dataVersion: number; onDataChanged?: MarkDataChanged }
export interface ExportProps { user: AppUser }
export interface PrivacySettingsProps {
  user: AppUser
  onDataChanged?: MarkDataChanged
  onUserUpdated: (user: AppUser) => void
  onAccountDeleted: () => void
}
export interface ConsentScreenProps {
  checks: ConsentChoices
  setChecks: ChangeConsentChecks
  onContinue: () => void | Promise<void>
  onDecline: () => void | Promise<void>
  busy: boolean
  error: string
}
export interface LogModalProps { open: boolean; onClose: () => void; onSave: SaveLog }
export interface WeightLogModalProps extends LogModalProps { unit: UnitPreference }

// Read API failures without trusting values thrown by the browser or network
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export function errorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number') {
    return error.status
  }
  return undefined
}
