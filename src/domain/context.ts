export type HealthLevel =
  | "healthy"
  | "attention"
  | "consider_compaction"
  | "consider_new_session"
  | "unknown";

export type RecommendedAction =
  | "continue"
  | "compact"
  | "fork"
  | "new_session"
  | "prepare_handoff"
  | "inspect";

export type TelemetrySource =
  | "measured"
  | "estimated"
  | "fallback"
  | "unavailable";

export interface ContextSnapshot {
  sessionId: string;
  observedAt: number;
  usedTokens?: number;
  contextLimit?: number;
  utilization?: number;
  recentMessageCount?: number;
  recentToolCallCount?: number;
  compactionCount?: number;
  compactionTrigger?: number;
  source?: TelemetrySource;
  objectiveChanged?: boolean;
  taskCompleted?: boolean;
}

export interface AssessmentReason {
  code: string;
  title: string;
  detail: string;
  evidence?: Record<string, number | string | boolean>;
}

export interface HealthAssessment {
  level: HealthLevel;
  recommendedAction: RecommendedAction;
  reasons: AssessmentReason[];
  assessedAt: number;
}
