import type {
  AuditFilter,
  Channel,
  ChannelFilter,
  ChannelType,
  Delivery,
  DeliveryFilter,
  Digest,
  DigestFilter,
  InboundFilter,
  InboundMessage,
  Notification,
  NotificationFilter,
  NotifyAdapter,
  NotifyAuditEntry,
  Preference,
  PreferenceFilter,
  ProviderFilter,
  ProviderRecord,
  RecipientSuppression,
  Subscription,
  SubscriptionFilter,
  SuppressionFilter,
  Template,
  TemplateFilter,
  TemplateVersion,
} from "../types.ts"

function clone<T>(value: T): T {
  return structuredClone(value)
}

function exactTenant(recordTenant: string | undefined, filterTenant: string | undefined): boolean {
  if (filterTenant === undefined) return true
  return recordTenant === filterTenant
}

/** In-memory, tenant-aware adapter for tests, demos and agent evaluations. */
export class MemoryNotifyAdapter implements NotifyAdapter {
  readonly name = "memory"
  readonly capabilities: readonly string[] = [
    "foundation",
    "email",
    "sms",
    "push",
    "in-app",
    "templates",
    "preferences",
    "digests",
    "inbound",
  ]

  private readonly channels = new Map<string, Channel>()
  private readonly providers = new Map<string, ProviderRecord>()
  private readonly templates = new Map<string, Template>()
  private readonly templateVersions = new Map<string, TemplateVersion>()
  private readonly notifications = new Map<string, Notification>()
  private readonly deliveries = new Map<string, Delivery>()
  private readonly preferences = new Map<string, Preference>()
  private readonly digests = new Map<string, Digest>()
  private readonly subscriptions = new Map<string, Subscription>()
  private readonly suppressions = new Map<string, RecipientSuppression>()
  private readonly inbound = new Map<string, InboundMessage>()
  private readonly audit: NotifyAuditEntry[] = []

  async saveChannel(channel: Channel): Promise<void> {
    this.channels.set(channel.id, clone(channel))
  }

  async getChannel(id: string): Promise<Channel | null> {
    const channel = this.channels.get(id)
    return channel ? clone(channel) : null
  }

  async listChannels(filter: ChannelFilter = {}): Promise<Channel[]> {
    return [...this.channels.values()]
      .filter(channel => {
        if (!exactTenant(channel.tenantId, filter.tenantId)) return false
        if (filter.type && channel.type !== filter.type) return false
        if (filter.enabled !== undefined && channel.enabled !== filter.enabled) return false
        return true
      })
      .sort((left, right) => left.type.localeCompare(right.type))
      .map(clone)
  }

  async saveProvider(provider: ProviderRecord): Promise<void> {
    this.providers.set(provider.name, clone(provider))
  }

  async getProvider(name: string): Promise<ProviderRecord | null> {
    const provider = this.providers.get(name)
    return provider ? clone(provider) : null
  }

  async listProviders(filter: ProviderFilter = {}): Promise<ProviderRecord[]> {
    return [...this.providers.values()]
      .filter(provider => {
        if (filter.channel && provider.channel !== filter.channel) return false
        if (filter.status && provider.status !== filter.status) return false
        return true
      })
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(clone)
  }

  async saveTemplate(template: Template): Promise<void> {
    this.templates.set(template.id, clone(template))
  }

  async getTemplate(id: string): Promise<Template | null> {
    const template = this.templates.get(id)
    return template ? clone(template) : null
  }

  async findTemplate(name: string, tenantId?: string): Promise<Template | null> {
    const template = [...this.templates.values()].find(item => item.name === name && item.tenantId === tenantId)
      ?? (tenantId !== undefined
        ? [...this.templates.values()].find(item => item.name === name && item.tenantId === undefined)
        : undefined)
    return template ? clone(template) : null
  }

  async listTemplates(filter: TemplateFilter = {}): Promise<Template[]> {
    return [...this.templates.values()]
      .filter(template => {
        if (!exactTenant(template.tenantId, filter.tenantId)) return false
        if (filter.name && template.name !== filter.name) return false
        if (filter.category && template.category !== filter.category) return false
        return true
      })
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(clone)
  }

  async saveTemplateVersion(version: TemplateVersion): Promise<void> {
    this.templateVersions.set(version.id, clone(version))
  }

  async getTemplateVersion(id: string): Promise<TemplateVersion | null> {
    const version = this.templateVersions.get(id)
    return version ? clone(version) : null
  }

  async findTemplateVersion(templateId: string, version: string): Promise<TemplateVersion | null> {
    const entry = [...this.templateVersions.values()].find(item => item.templateId === templateId && item.version === version)
    return entry ? clone(entry) : null
  }

  async listTemplateVersions(templateId?: string): Promise<TemplateVersion[]> {
    return [...this.templateVersions.values()]
      .filter(version => !templateId || version.templateId === templateId)
      .sort((left, right) => left.version.localeCompare(right.version, undefined, {numeric: true}))
      .map(clone)
  }

  async saveNotification(notification: Notification): Promise<void> {
    this.notifications.set(notification.id, clone(notification))
  }

  async getNotification(id: string): Promise<Notification | null> {
    const notification = this.notifications.get(id)
    return notification ? clone(notification) : null
  }

  async listNotifications(filter: NotificationFilter = {}): Promise<Notification[]> {
    return [...this.notifications.values()]
      .filter(notification => {
        if (!exactTenant(notification.tenantId, filter.tenantId)) return false
        if (filter.userId && notification.userId !== filter.userId) return false
        if (filter.status && notification.status !== filter.status) return false
        if (filter.category && notification.category !== filter.category) return false
        if (filter.channel && !notification.channels.includes(filter.channel)) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async saveDelivery(delivery: Delivery): Promise<void> {
    this.deliveries.set(delivery.id, clone(delivery))
  }

  async getDelivery(id: string): Promise<Delivery | null> {
    const delivery = this.deliveries.get(id)
    return delivery ? clone(delivery) : null
  }

  async listDeliveries(filter: DeliveryFilter = {}): Promise<Delivery[]> {
    return [...this.deliveries.values()]
      .filter(delivery => {
        if (!exactTenant(delivery.tenantId, filter.tenantId)) return false
        if (filter.notificationId && delivery.notificationId !== filter.notificationId) return false
        if (filter.channel && delivery.channel !== filter.channel) return false
        if (filter.status && delivery.status !== filter.status) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async savePreference(preference: Preference): Promise<void> {
    this.preferences.set(preference.id, clone(preference))
  }

  async getPreference(id: string): Promise<Preference | null> {
    const preference = this.preferences.get(id)
    return preference ? clone(preference) : null
  }

  async findPreference(input: {
    userId: string
    channel: ChannelType
    category: string
    tenantId?: string
    organizationId?: string
  }): Promise<Preference | null> {
    const preference = [...this.preferences.values()]
      .filter(item =>
        item.userId === input.userId
        && item.channel === input.channel
        && item.category === input.category
        && item.tenantId === input.tenantId
        && item.organizationId === input.organizationId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0]
    return preference ? clone(preference) : null
  }

  async listPreferences(filter: PreferenceFilter = {}): Promise<Preference[]> {
    return [...this.preferences.values()]
      .filter(preference => {
        if (!exactTenant(preference.tenantId, filter.tenantId)) return false
        if (filter.userId && preference.userId !== filter.userId) return false
        if (filter.organizationId && preference.organizationId !== filter.organizationId) return false
        if (filter.channel && preference.channel !== filter.channel) return false
        if (filter.category && preference.category !== filter.category) return false
        if (filter.enabled !== undefined && preference.enabled !== filter.enabled) return false
        return true
      })
      .sort((left, right) => `${left.userId}:${left.category}:${left.channel}`.localeCompare(`${right.userId}:${right.category}:${right.channel}`))
      .map(clone)
  }

  async saveDigest(digest: Digest): Promise<void> {
    this.digests.set(digest.id, clone(digest))
  }

  async getDigest(id: string): Promise<Digest | null> {
    const digest = this.digests.get(id)
    return digest ? clone(digest) : null
  }

  async listDigests(filter: DigestFilter = {}): Promise<Digest[]> {
    return [...this.digests.values()]
      .filter(digest => {
        if (!exactTenant(digest.tenantId, filter.tenantId)) return false
        if (filter.userId && digest.userId !== filter.userId) return false
        if (filter.status && digest.status !== filter.status) return false
        return true
      })
      .sort((left, right) => left.windowStart.localeCompare(right.windowStart))
      .map(clone)
  }

  async saveSubscription(subscription: Subscription): Promise<void> {
    this.subscriptions.set(subscription.id, clone(subscription))
  }

  async getSubscription(id: string): Promise<Subscription | null> {
    const subscription = this.subscriptions.get(id)
    return subscription ? clone(subscription) : null
  }

  async findSubscription(input: {
    userId: string
    category: string
    topic?: string
    tenantId?: string
  }): Promise<Subscription | null> {
    const subscription = [...this.subscriptions.values()].find(item =>
      item.userId === input.userId
      && item.category === input.category
      && item.tenantId === input.tenantId
      && (input.topic === undefined || item.topic === input.topic),
    )
    return subscription ? clone(subscription) : null
  }

  async listSubscriptions(filter: SubscriptionFilter = {}): Promise<Subscription[]> {
    return [...this.subscriptions.values()]
      .filter(subscription => {
        if (!exactTenant(subscription.tenantId, filter.tenantId)) return false
        if (filter.userId && subscription.userId !== filter.userId) return false
        if (filter.category && subscription.category !== filter.category) return false
        if (filter.status && subscription.status !== filter.status) return false
        return true
      })
      .sort((left, right) => left.category.localeCompare(right.category))
      .map(clone)
  }

  async deleteSubscription(id: string): Promise<void> {
    this.subscriptions.delete(id)
  }

  async saveSuppression(suppression: RecipientSuppression): Promise<void> {
    this.suppressions.set(suppression.id, clone(suppression))
  }

  async getSuppression(id: string): Promise<RecipientSuppression | null> {
    const suppression = this.suppressions.get(id)
    return suppression ? clone(suppression) : null
  }

  async findSuppression(input: {channel: ChannelType; recipient: string; tenantId?: string}): Promise<RecipientSuppression | null> {
    const suppression = [...this.suppressions.values()]
      .filter(item =>
        item.channel === input.channel
        && item.recipient === input.recipient
        && item.tenantId === input.tenantId
        && item.permanent)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0]
    return suppression ? clone(suppression) : null
  }

  async listSuppressions(filter: SuppressionFilter = {}): Promise<RecipientSuppression[]> {
    return [...this.suppressions.values()]
      .filter(suppression => {
        if (!exactTenant(suppression.tenantId, filter.tenantId)) return false
        if (filter.channel && suppression.channel !== filter.channel) return false
        if (filter.recipient && suppression.recipient !== filter.recipient) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async deleteSuppression(id: string): Promise<void> {
    this.suppressions.delete(id)
  }

  async saveInbound(message: InboundMessage): Promise<void> {
    this.inbound.set(message.id, clone(message))
  }

  async getInbound(id: string): Promise<InboundMessage | null> {
    const message = this.inbound.get(id)
    return message ? clone(message) : null
  }

  async findInboundEvent(eventId: string, tenantId?: string): Promise<InboundMessage | null> {
    const message = [...this.inbound.values()].find(item =>
      (item.id === eventId || item.payload.eventId === eventId)
      && (tenantId === undefined || item.tenantId === tenantId),
    )
    return message ? clone(message) : null
  }

  async listInbound(filter: InboundFilter = {}): Promise<InboundMessage[]> {
    return [...this.inbound.values()]
      .filter(message => {
        if (!exactTenant(message.tenantId, filter.tenantId)) return false
        if (filter.status && message.status !== filter.status) return false
        if (filter.source && message.source !== filter.source) return false
        return true
      })
      .sort((left, right) => left.receivedAt.localeCompare(right.receivedAt))
      .map(clone)
  }

  async deleteInbound(id: string): Promise<void> {
    this.inbound.delete(id)
  }

  async deleteNotification(id: string): Promise<void> {
    this.notifications.delete(id)
  }

  async deleteDelivery(id: string): Promise<void> {
    this.deliveries.delete(id)
  }

  async deletePreference(id: string): Promise<void> {
    this.preferences.delete(id)
  }

  async deleteDigest(id: string): Promise<void> {
    this.digests.delete(id)
  }

  async appendAudit(entry: NotifyAuditEntry): Promise<void> {
    this.audit.push(clone(entry))
  }

  async listAudit(filter: AuditFilter = {}): Promise<NotifyAuditEntry[]> {
    const entries = this.audit
      .filter(entry => {
        if (!exactTenant(entry.tenantId, filter.tenantId)) return false
        if (filter.action && entry.action !== filter.action) return false
        if (filter.actorId && entry.actorId !== filter.actorId) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
    return filter.limit && filter.limit > 0 ? entries.slice(-filter.limit) : entries
  }
}
