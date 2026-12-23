import {RaitonCommand} from "raiton/core"
import type {Command} from "commander"
import {NotifyCliService, type CliResult} from "../cli/service.ts"

function emit(result: CliResult, options: Record<string, any> = {}): void {
  if (result.data !== undefined) {
    if (options.json || options.ci) {
      const payload = Array.isArray(result.data)
        ? {code: result.code, data: result.data}
        : {code: result.code, ...((result.data && typeof result.data === "object") ? result.data as object : {result: result.data})}
      process.stdout.write(JSON.stringify(payload) + "\n")
    } else if (result.message) {
      process.stdout.write(`${result.message}\n`)
    } else if (typeof result.data === "string") {
      process.stdout.write(`${result.data}\n`)
    } else {
      process.stdout.write(JSON.stringify(result.data, null, 2) + "\n")
    }
  } else if (result.message) {
    if (options.json || options.ci) process.stdout.write(JSON.stringify({code: result.code, message: result.message}) + "\n")
    else process.stdout.write(`${result.message}\n`)
  }
  process.exitCode = result.code
}

export abstract class NotifyDomainCommand extends RaitonCommand {
  protected readonly service: NotifyCliService

  constructor(cli: Command, workdir: string, appdir = "") {
    super(cli, workdir, appdir)
    this.service = new NotifyCliService(workdir)
  }

  protected get notifyParent(): Command {
    const existing = this.cli.commands.find(command => command.name() === "notify")
    if (existing) return existing
    return this.cli
      .command("notify")
      .description("Notifications (@raiton/notify)")
  }

  protected define(parent: Command, name: string, description: string, configure: (command: Command) => void): Command {
    const existing = parent.commands.find(command => command.name() === name)
    if (existing) {
      if ((existing as any).__raitonNotifyCommand) return existing
      const index = parent.commands.indexOf(existing)
      if (index >= 0) (parent.commands as Command[]).splice(index, 1)
    }
    const command = parent.command(name).description(description)
    ;(command as any).__raitonNotifyCommand = true
    configure(command)
    return command
  }

  protected options(command: any): Record<string, any> {
    if (command && typeof command.opts === "function") return command.opts()
    return command && typeof command === "object" ? command : {}
  }

  protected async done(result: CliResult | Promise<CliResult>, options: Record<string, any> = {}): Promise<void> {
    emit(await result, options)
  }
}

export default class NotifyCommand extends NotifyDomainCommand {
  readonly name = "notify"
  readonly description = "Notifications (@raiton/notify)"
  readonly version = "0.1.0-beta.4"

  register(): void {
    const notify = this.notifyParent

    this.define(notify, "init", "Initialise @raiton/notify dans une application Raiton", command => {
      command
        .option("--preset <preset>", "local, team, regulated", "local")
        .option("--capabilities <liste>", "Capacités séparées par des virgules")
        .option("--channels <liste>", "Canaux par défaut séparés par des virgules")
        .option("--mode <mode>", "single, multi", "single")
        .option("--locale <locale>", "Locale par défaut")
        .option("--adapter <nom>", "Adaptateur (memory)")
        .option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite", "postgres")
        .option("--directory <dir>", "Répertoire de persistance", "source/database")
        .option("--dry-run", "Aucune écriture")
        .option("--yes", "Mode non interactif")
        .option("--force", "Remplace la configuration existante")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.init(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "doctor", "Diagnostique les fournisseurs, files et préférences", command => {
      command.option("--json", "Sortie JSON").option("--ci", "Sortie CI")
        .action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "capabilities", "Liste les capacités et leur disponibilité", command => {
      command.option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.capabilities(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "send", "Envoie une notification de test ou réelle", command => {
      command
        .option("--user <id>", "Identifiant du destinataire")
        .option("--to <adresse>", "Adresse, numéro ou jeton")
        .option("--category <catégorie>", "Catégorie", "transactional")
        .option("--template <nom>", "Template")
        .option("--channels <liste>", "Canaux séparés par des virgules")
        .option("--priority <priorité>", "low, normal, high, critical")
        .option("--locale <locale>", "Locale")
        .option("--data <json>", "Variables du template")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.send(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "template", "Crée, versionne, prévisualise ou déprécie un template", command => {
      command
        .option("--action <action>", "create, version, preview, test, deprecate, list", "list")
        .option("--name <nom>", "Nom du template")
        .option("--category <catégorie>", "Catégorie")
        .option("--channels <liste>", "Canaux séparés par des virgules")
        .option("--body <contenu>", "Corps du template")
        .option("--subject <sujet>", "Sujet")
        .option("--format <format>", "text, html")
        .option("--locale <locale>", "Locale")
        .option("--version <version>", "Version")
        .option("--data <json>", "Variables d'aperçu")
        .option("--sunset-at <iso>", "Date de retrait")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.template(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "preferences", "Liste, met à jour ou désabonne des préférences", command => {
      command
        .option("--action <action>", "list, set, unsubscribe", "list")
        .option("--user <id>", "Utilisateur")
        .option("--channel <canal>", "email, sms, push, in-app")
        .option("--category <catégorie>", "Catégorie")
        .option("--disable", "Désactiver la préférence")
        .option("--locale <locale>", "Locale")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.preferences({...this.options(cmd), enabled: !this.options(cmd).disable}), this.options(cmd)))
    })

    this.define(notify, "inbox", "Liste, lit ou archive la boîte in-app", command => {
      command
        .option("--action <action>", "list, read, archive", "list")
        .option("--user <id>", "Utilisateur")
        .option("--id <id>", "Notification")
        .option("--unread", "Non lues uniquement")
        .option("--archived", "Archivées uniquement")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.inbox(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "digest", "Crée, exécute ou liste les digests", command => {
      command
        .option("--action <action>", "list, create, run", "list")
        .option("--user <id>", "Utilisateur")
        .option("--category <catégorie>", "Catégorie")
        .option("--id <id>", "Digest")
        .option("--window-start <iso>", "Début de fenêtre")
        .option("--window-end <iso>", "Fin de fenêtre")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.digest(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "inbound", "Reçoit ou liste les webhooks entrants", command => {
      command
        .option("--action <action>", "list, receive", "list")
        .option("--source <source>", "Source du webhook")
        .option("--payload <json>", "Payload JSON")
        .option("--raw <contenu>", "Corps brut signé")
        .option("--signature <signature>", "Signature")
        .option("--timestamp <timestamp>", "Timestamp")
        .option("--event-id <id>", "Identifiant d'événement")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.inbound(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "privacy", "Exporte, efface ou purge les données selon la rétention", command => {
      command
        .option("--action <action>", "export, erase, retention", "export")
        .option("--user <id>", "Utilisateur concerné")
        .option("--tenant <id>", "Tenant")
        .option("--at <iso>", "Date de référence pour la rétention")
        .option("--yes", "Confirme une opération destructive")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.privacy(this.options(cmd)), this.options(cmd)))
    })

    this.define(notify, "generate", "Génère le schéma SQL et le squelette d'adaptateur", command => {
      command
        .option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic", "generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite", "postgres")
        .option("--out <dir>", "Répertoire de sortie", "source/database")
        .option("--prefix <prefix>", "Préfixe des tables", "")
        .option("--dry-run", "Aucune écriture")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.generate(this.options(cmd)), this.options(cmd)))
    })

    notify.action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
  }
}
