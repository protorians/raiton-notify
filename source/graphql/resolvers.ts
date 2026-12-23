import "reflect-metadata"
import {Arg, GqlContext, Mutation, Query, Resolver} from "raiton/graphql"
import {Authenticate} from "raiton/auth"
import {t} from "raiton/contracts"
import {Hookable} from "raiton/framework"
import {requestContext} from "../http/helpers.ts"
import * as C from "../cqrs/contracts.ts"
import {dispatchCommand, dispatchQuery} from "../cqrs/dispatch.ts"
import {scopesForContract} from "../scopes.ts"

function queryOptions(contract: string) {
  return {result: t.any(), scopes: [...scopesForContract(contract)]}
}

function mutationOptions(contract: string) {
  return {result: t.any(), scopes: [...scopesForContract(contract)]}
}

/** Optional GraphQL surface delegating to the same CQRS handlers as REST. */
@Hookable()
@Resolver("NotifyQuery")
@Authenticate("jwt")
export class NotifyGraphQLResolver {
  @Query("notification", queryOptions("notify.get"))
  notification(
    @Arg("notificationId", t.string()) notificationId: string,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.GetNotificationQuery, {notificationId}, requestContext(context))
  }

  @Query("notifications", queryOptions("notify.list"))
  notifications(
    @Arg("userId", t.optional(t.string())) userId?: string,
    @Arg("status", t.optional(t.string())) status?: string,
    @Arg("category", t.optional(t.string())) category?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.ListNotificationsQuery, {userId, status, category}, requestContext(context))
  }

  @Query("templates", queryOptions("notify.templates.list"))
  templates(
    @Arg("name", t.optional(t.string())) name?: string,
    @Arg("category", t.optional(t.string())) category?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.ListTemplatesQuery, {name, category}, requestContext(context))
  }

  @Query("previewTemplate", queryOptions("notify.templates.preview"))
  previewTemplate(
    @Arg("template", t.string()) template: string,
    @Arg("locale", t.optional(t.string())) locale?: string,
    @Arg("variables", t.optional(t.any())) variables?: Record<string, unknown>,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.PreviewTemplateQuery, {template, locale, variables}, requestContext(context))
  }

  @Query("preferences", queryOptions("notify.preference.list"))
  preferences(
    @Arg("userId", t.optional(t.string())) userId?: string,
    @Arg("channel", t.optional(t.string())) channel?: string,
    @Arg("category", t.optional(t.string())) category?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.ListPreferencesQuery, {userId, channel, category}, requestContext(context))
  }

  @Query("inbox", queryOptions("notify.inbox"))
  inbox(
    @Arg("userId", t.string()) userId: string,
    @Arg("unreadOnly", t.optional(t.boolean())) unreadOnly?: boolean,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.InboxListQuery, {userId, unreadOnly}, requestContext(context))
  }

  @Query("digests", queryOptions("notify.digest.list"))
  digests(
    @Arg("userId", t.optional(t.string())) userId?: string,
    @Arg("status", t.optional(t.string())) status?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.ListDigestsQuery, {userId, status}, requestContext(context))
  }

  @Query("inbound", queryOptions("notify.inbound.list"))
  inbound(
    @Arg("status", t.optional(t.string())) status?: string,
    @Arg("source", t.optional(t.string())) source?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchQuery(C.ListInboundQuery, {status, source}, requestContext(context))
  }

  @Query("channels", queryOptions("notify.channels.list"))
  channels(@GqlContext() context?: any) {
    return dispatchQuery(C.ListChannelsQuery, {}, requestContext(context))
  }

  @Query("health", queryOptions("notify.health"))
  health(@GqlContext() context?: any) {
    return dispatchQuery(C.NotifyHealthQuery, {}, requestContext(context))
  }
}

@Hookable()
@Resolver("NotifyMutation")
@Authenticate("jwt")
export class NotifyGraphQLMutationResolver {
  @Mutation("send", mutationOptions("notify.send"))
  send(
    @Arg("userId", t.string()) userId: string,
    @Arg("recipient", t.string()) recipient: string,
    @Arg("category", t.string()) category: string,
    @Arg("template", t.optional(t.string())) template?: string,
    @Arg("channels", t.optional(t.array(t.string()))) channels?: string[],
    @Arg("data", t.optional(t.any())) data?: Record<string, unknown>,
    @Arg("locale", t.optional(t.string())) locale?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.SendNotificationCommand, {
      userId,
      recipient,
      category,
      template,
      channels,
      data,
      locale,
    }, requestContext(context))
  }

  @Mutation("createTemplate", mutationOptions("notify.template.create"))
  createTemplate(
    @Arg("name", t.string()) name: string,
    @Arg("category", t.string()) category: string,
    @Arg("channels", t.array(t.string())) channels: string[],
    @Arg("body", t.string()) body: string,
    @Arg("subject", t.optional(t.string())) subject?: string,
    @Arg("locale", t.optional(t.string())) locale?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.CreateTemplateCommand, {
      name,
      category,
      channels,
      body,
      subject,
      locale,
    }, requestContext(context))
  }

  @Mutation("addTemplateVersion", mutationOptions("notify.template.version"))
  addTemplateVersion(
    @Arg("template", t.string()) template: string,
    @Arg("body", t.string()) body: string,
    @Arg("subject", t.optional(t.string())) subject?: string,
    @Arg("version", t.optional(t.string())) version?: string,
    @Arg("locale", t.optional(t.string())) locale?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.AddTemplateVersionCommand, {
      template,
      body,
      subject,
      version,
      locale,
    }, requestContext(context))
  }

  @Mutation("deprecateTemplate", mutationOptions("notify.template.deprecate"))
  deprecateTemplate(
    @Arg("template", t.string()) template: string,
    @Arg("version", t.string()) version: string,
    @Arg("sunsetAt", t.optional(t.string())) sunsetAt?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.DeprecateTemplateCommand, {template, version, sunsetAt}, requestContext(context))
  }

  @Mutation("updatePreference", mutationOptions("notify.preference.set"))
  updatePreference(
    @Arg("userId", t.string()) userId: string,
    @Arg("channel", t.string()) channel: string,
    @Arg("category", t.string()) category: string,
    @Arg("enabled", t.boolean()) enabled: boolean,
    @Arg("locale", t.optional(t.string())) locale?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.SetPreferenceCommand, {
      userId,
      channel,
      category,
      enabled,
      locale,
    }, requestContext(context))
  }

  @Mutation("unsubscribe", mutationOptions("notify.preference.unsubscribe"))
  unsubscribe(
    @Arg("userId", t.string()) userId: string,
    @Arg("category", t.string()) category: string,
    @Arg("channels", t.optional(t.array(t.string()))) channels?: string[],
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.UnsubscribeCommand, {userId, category, channels}, requestContext(context))
  }

  @Mutation("markInboxRead", mutationOptions("notify.inbox.read"))
  markInboxRead(
    @Arg("notificationId", t.string()) notificationId: string,
    @Arg("userId", t.string()) userId: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.MarkInboxReadCommand, {notificationId, userId}, requestContext(context))
  }

  @Mutation("archiveInbox", mutationOptions("notify.inbox.archive"))
  archiveInbox(
    @Arg("notificationId", t.string()) notificationId: string,
    @Arg("userId", t.string()) userId: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.ArchiveInboxCommand, {notificationId, userId}, requestContext(context))
  }

  @Mutation("createDigest", mutationOptions("notify.digest.create"))
  createDigest(
    @Arg("userId", t.string()) userId: string,
    @Arg("category", t.string()) category: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.CreateDigestCommand, {userId, category}, requestContext(context))
  }

  @Mutation("runDigest", mutationOptions("notify.digest.run"))
  runDigest(
    @Arg("digestId", t.string()) digestId: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.RunDigestCommand, {digestId}, requestContext(context))
  }

  @Mutation("recordDeliveryEvent", mutationOptions("notify.delivery.record"))
  recordDeliveryEvent(
    @Arg("channel", t.string()) channel: string,
    @Arg("status", t.string()) status: string,
    @Arg("deliveryId", t.optional(t.string())) deliveryId?: string,
    @Arg("notificationId", t.optional(t.string())) notificationId?: string,
    @Arg("error", t.optional(t.string())) error?: string,
    @GqlContext() context?: any,
  ) {
    return dispatchCommand(C.RecordDeliveryEventCommand, {
      channel,
      status,
      deliveryId,
      notificationId,
      error,
    }, requestContext(context))
  }
}
