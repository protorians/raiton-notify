import type {NotifyConfig} from "./types.ts"

export interface NotifyJobDefinition {
  name: string
  queue: string
  description: string
  deduplicationKey: string
  retry: {attempts: number; backoffMs: number}
  dlq: boolean
  timeoutMs: number
  schedule: string | null
}

/**
 * Job descriptors consumed by the host Raiton queue. The module never
 * implements a queue: it declares names, deduplication keys, retries and DLQ
 * semantics, and the host applies its own outbox and retry policy.
 */
export const NOTIFY_JOBS: readonly NotifyJobDefinition[] = [
  {
    name: "notify.send",
    queue: "notify",
    description: "Envoie une notification sur les canaux autorisés.",
    deduplicationKey: "notify:send:{notificationId}",
    retry: {attempts: 5, backoffMs: 30_000},
    dlq: true,
    timeoutMs: 60_000,
    schedule: null,
  },
  {
    name: "notify.digest.run",
    queue: "notify",
    description: "Agrège et envoie les digests arrivés à échéance.",
    deduplicationKey: "notify:digest:{tenantId}:{windowEnd}",
    retry: {attempts: 3, backoffMs: 60_000},
    dlq: true,
    timeoutMs: 300_000,
    schedule: "0 * * * *",
  },
  {
    name: "notify.preference.reconcile",
    queue: "notify",
    description: "Réconcilie les consentements et préférences provenant d'auth/compliance.",
    deduplicationKey: "notify:preferences:{tenantId}:{date}",
    retry: {attempts: 3, backoffMs: 60_000},
    dlq: true,
    timeoutMs: 300_000,
    schedule: "0 4 * * *",
  },
  {
    name: "notify.inbound.process",
    queue: "notify",
    description: "Traite les webhooks entrants reçus, y compris les rebonds et désabonnements.",
    deduplicationKey: "notify:inbound:{eventId}",
    retry: {attempts: 5, backoffMs: 10_000},
    dlq: true,
    timeoutMs: 60_000,
    schedule: null,
  },
]

export interface NotifyJobPlan {
  jobs: NotifyJobDefinition[]
  queues: string[]
  outbox: boolean
}

export function planNotifyJobs(config: NotifyConfig): NotifyJobPlan {
  const enabled = new Set(config.capabilities)
  const jobs = NOTIFY_JOBS.filter(job => {
    if (job.name.startsWith("notify.digest.")) return enabled.has("digests")
    if (job.name.startsWith("notify.preference.")) return enabled.has("preferences")
    if (job.name.startsWith("notify.inbound.")) return enabled.has("inbound")
    return enabled.has("email") || enabled.has("sms") || enabled.has("push") || enabled.has("in-app")
  })
  return {
    jobs: jobs.map(job => ({...job, retry: {...job.retry}})),
    queues: [...new Set(jobs.map(job => job.queue))],
    outbox: enabled.has("preferences") || enabled.has("inbound"),
  }
}
