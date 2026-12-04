import "reflect-metadata"
import type {ChannelType} from "./types.ts"

const NOTIFIABLE = Symbol.for("@raiton/notify:notifiable-fields")
const PREFERENCE = Symbol.for("@raiton/notify:preference-fields")
const TEMPLATE = Symbol.for("@raiton/notify:template-fields")

export interface NotifiableOptions {
  category: string
  channels?: ChannelType[]
  priority?: "low" | "normal" | "high" | "critical"
}

export interface NotifiableMetadata extends NotifiableOptions {
  property: string
}

/** Mark a property as a notification payload or contact field. Metadata only. */
export function Notifiable(options: NotifiableOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = notifiableFields(target.constructor)
    fields[propertyKey] = {priority: "normal", ...options, property: propertyKey}
    Reflect.defineMetadata(NOTIFIABLE, fields, target.constructor)
  }
}

export function notifiableFields(target: Function): Record<string, NotifiableMetadata> {
  return {...(Reflect.getMetadata(NOTIFIABLE, target) ?? {})}
}

export interface PreferenceScopedOptions {
  channel: ChannelType
  category: string
  quietHours?: {start: string; end: string; timeZone: string}
}

export interface PreferenceScopedMetadata extends PreferenceScopedOptions {
  property: string
}

/** Declare that a preference field must be resolved through the preference service. */
export function PreferenceScoped(options: PreferenceScopedOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = preferenceFields(target.constructor)
    fields[propertyKey] = {...options, property: propertyKey}
    Reflect.defineMetadata(PREFERENCE, fields, target.constructor)
  }
}

export function preferenceFields(target: Function): Record<string, PreferenceScopedMetadata> {
  return {...(Reflect.getMetadata(PREFERENCE, target) ?? {})}
}

export interface TemplateBoundOptions {
  template: string
  version?: string
  channel?: ChannelType
}

export interface TemplateBoundMetadata extends TemplateBoundOptions {
  property: string
}

/** Bind a property to a versioned template used by the send pipeline. */
export function TemplateBound(options: TemplateBoundOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = templateFields(target.constructor)
    fields[propertyKey] = {...options, property: propertyKey}
    Reflect.defineMetadata(TEMPLATE, fields, target.constructor)
  }
}

export function templateFields(target: Function): Record<string, TemplateBoundMetadata> {
  return {...(Reflect.getMetadata(TEMPLATE, target) ?? {})}
}

export interface InboxScopedOptions {
  category?: string
  priority?: "low" | "normal" | "high" | "critical"
}

const INBOX = Symbol.for("@raiton/notify:inbox-fields")

export interface InboxScopedMetadata extends InboxScopedOptions {
  property: string
}

/** Mark a property as an in-app notification entry candidate. */
export function InboxScoped(options: InboxScopedOptions = {}): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = inboxFields(target.constructor)
    fields[propertyKey] = {priority: "normal", ...options, property: propertyKey}
    Reflect.defineMetadata(INBOX, fields, target.constructor)
  }
}

export function inboxFields(target: Function): Record<string, InboxScopedMetadata> {
  return {...(Reflect.getMetadata(INBOX, target) ?? {})}
}
