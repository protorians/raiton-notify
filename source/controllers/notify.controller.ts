import "reflect-metadata"
import {Authenticate, Public, Scopes} from "raiton/auth"
import {Body, Controllable, Get, HealthCheck, Hookable, Post, Query, Req} from "raiton/framework"
import {Input, Output} from "raiton/contracts"
import {notifyHealth} from "../plugin.ts"
import {requestContext, run} from "../http/helpers.ts"
import * as C from "../cqrs/contracts.ts"
import {dispatchCommand, dispatchQuery} from "../cqrs/dispatch.ts"
import {
  ChannelUpdateBody,
  DigestRunBody,
  InboxActionBody,
  InboundBody,
  PreferenceBody,
  PreviewTemplateBody,
  PrivacySubjectBody,
  RetentionBody,
  SendBody,
  TemplateBody,
  TemplateVersionBody,
  UnsubscribeBody,
  View,
} from "../http/contracts.ts"

@Hookable()
@Controllable("/notify")
export class NotifyController {
  @Get("/health")
  @Public()
  @HealthCheck({summary: "Santé de @raiton/notify"})
  @Output(View)
  health() {
    return run(() => notifyHealth())
  }

  @Post("/send")
  @Authenticate("jwt")
  @Scopes("notify:send")
  @Input(SendBody)
  @Output(View)
  send(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.SendNotificationCommand, body, requestContext(req)))
  }

  @Get("/status")
  @Authenticate("jwt")
  @Scopes("notify:read")
  @Output(View)
  status(@Query("notificationId") notificationId?: string, @Req() req?: any) {
    return run(() => dispatchQuery(C.GetNotificationQuery, {notificationId}, requestContext(req)))
  }

  @Get("/notifications")
  @Authenticate("jwt")
  @Scopes("notify:read")
  @Output(View)
  notifications(
    @Query("userId") userId?: string,
    @Query("status") status?: string,
    @Query("category") category?: string,
    @Query("channel") channel?: string,
    @Req() req?: any,
  ) {
    return run(() => dispatchQuery(C.ListNotificationsQuery, {userId, status, category, channel}, requestContext(req)))
  }

  @Post("/deliveries/event")
  @Authenticate("jwt")
  @Scopes("notify:delivery:write")
  @Input(View)
  @Output(View)
  deliveryEvent(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.RecordDeliveryEventCommand, body, requestContext(req)))
  }

  @Get("/templates")
  @Authenticate("jwt")
  @Scopes("notify:templates:read")
  @Output(View)
  templates(
    @Query("name") name?: string,
    @Query("category") category?: string,
    @Req() req?: any,
  ) {
    return run(() => dispatchQuery(C.ListTemplatesQuery, {name, category}, requestContext(req)))
  }

  @Post("/templates")
  @Authenticate("jwt")
  @Scopes("notify:templates:write")
  @Input(TemplateBody)
  @Output(View)
  createTemplate(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.CreateTemplateCommand, body, requestContext(req)))
  }

  @Post("/templates/version")
  @Authenticate("jwt")
  @Scopes("notify:templates:write")
  @Input(TemplateVersionBody)
  @Output(View)
  templateVersion(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.AddTemplateVersionCommand, body, requestContext(req)))
  }

  @Post("/templates/preview")
  @Authenticate("jwt")
  @Scopes("notify:templates:read")
  @Input(PreviewTemplateBody)
  @Output(View)
  previewTemplate(@Body() body: any, @Req() req: any) {
    return run(() => dispatchQuery(C.PreviewTemplateQuery, body, requestContext(req)))
  }

  @Get("/preferences")
  @Authenticate("jwt")
  @Scopes("notify:preferences:read")
  @Output(View)
  preferences(
    @Query("userId") userId?: string,
    @Query("channel") channel?: string,
    @Query("category") category?: string,
    @Req() req?: any,
  ) {
    return run(() => dispatchQuery(C.ListPreferencesQuery, {userId, channel, category}, requestContext(req)))
  }

  @Post("/preferences")
  @Authenticate("jwt")
  @Scopes("notify:preferences:write")
  @Input(PreferenceBody)
  @Output(View)
  setPreference(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.SetPreferenceCommand, body, requestContext(req)))
  }

  @Post("/preferences/unsubscribe")
  @Authenticate("jwt")
  @Scopes("notify:preferences:write")
  @Input(UnsubscribeBody)
  @Output(View)
  unsubscribe(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.UnsubscribeCommand, body, requestContext(req)))
  }

  @Get("/inbox")
  @Authenticate("jwt")
  @Scopes("notify:inbox:read")
  @Output(View)
  inbox(
    @Query("userId") userId?: string,
    @Query("unreadOnly") unreadOnly?: string,
    @Query("archived") archived?: string,
    @Query("limit") limit?: string,
    @Req() req?: any,
  ) {
    return run(() => dispatchQuery(C.InboxListQuery, {
      userId,
      unreadOnly: unreadOnly === undefined ? undefined : unreadOnly === "true",
      archived: archived === undefined ? undefined : archived === "true",
      limit: limit === undefined ? undefined : Number(limit),
    }, requestContext(req)))
  }

  @Post("/inbox/read")
  @Authenticate("jwt")
  @Scopes("notify:inbox:write")
  @Input(InboxActionBody)
  @Output(View)
  readInbox(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.MarkInboxReadCommand, body, requestContext(req)))
  }

  @Post("/inbox/archive")
  @Authenticate("jwt")
  @Scopes("notify:inbox:write")
  @Input(InboxActionBody)
  @Output(View)
  archiveInbox(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.ArchiveInboxCommand, body, requestContext(req)))
  }

  @Get("/inbox/badge")
  @Authenticate("jwt")
  @Scopes("notify:inbox:read")
  @Output(View)
  badge(@Query("userId") userId?: string, @Req() req?: any) {
    return run(() => dispatchQuery(C.InboxBadgeQuery, {userId}, requestContext(req)))
  }

  @Get("/digests")
  @Authenticate("jwt")
  @Scopes("notify:digest:read")
  @Output(View)
  digests(
    @Query("userId") userId?: string,
    @Query("status") status?: string,
    @Req() req?: any,
  ) {
    return run(() => dispatchQuery(C.ListDigestsQuery, {userId, status}, requestContext(req)))
  }

  @Post("/digests")
  @Authenticate("jwt")
  @Scopes("notify:digest:write")
  @Input(View)
  @Output(View)
  createDigest(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.CreateDigestCommand, body, requestContext(req)))
  }

  @Post("/digests/run")
  @Authenticate("jwt")
  @Scopes("notify:digest:write")
  @Input(DigestRunBody)
  @Output(View)
  runDigest(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.RunDigestCommand, body, requestContext(req)))
  }

  @Post("/inbound")
  @Authenticate("jwt")
  @Scopes("notify:inbound:write")
  @Input(InboundBody)
  @Output(View)
  inbound(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.ReceiveInboundCommand, body, requestContext(req)))
  }

  @Get("/channels")
  @Authenticate("jwt")
  @Scopes("notify:read")
  @Output(View)
  channels(@Req() req?: any) {
    return run(() => dispatchQuery(C.ListChannelsQuery, {}, requestContext(req)))
  }

  @Post("/channels/update")
  @Authenticate("jwt")
  @Scopes("notify:admin")
  @Input(ChannelUpdateBody)
  @Output(View)
  updateChannel(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.UpdateChannelCommand, body, requestContext(req)))
  }

  @Post("/privacy/export")
  @Authenticate("jwt")
  @Scopes("notify:privacy:read")
  @Input(PrivacySubjectBody)
  @Output(View)
  exportPrivacy(@Body() body: any, @Req() req: any) {
    return run(() => dispatchQuery(C.ExportUserDataQuery, body, requestContext(req)))
  }

  @Post("/privacy/erase")
  @Authenticate("jwt")
  @Scopes("notify:privacy:erase")
  @Input(PrivacySubjectBody)
  @Output(View)
  erasePrivacy(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.EraseUserDataCommand, body, requestContext(req)))
  }

  @Post("/privacy/retention")
  @Authenticate("jwt")
  @Scopes("notify:admin")
  @Input(RetentionBody)
  @Output(View)
  runRetention(@Body() body: any, @Req() req: any) {
    return run(() => dispatchCommand(C.RunRetentionCommand, body, requestContext(req)))
  }
}
