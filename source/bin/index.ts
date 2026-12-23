#!/usr/bin/env node
import "reflect-metadata"
import {Command} from "commander"
import {RaitonCommands, RaitonConfig} from "raiton/core"
import NotifyCommand from "../commands/definitions.ts"

const cli = new Command().name("raiton-notify").version("0.1.0-beta.4")

try {
  await RaitonConfig.sync(process.cwd())
} catch {
  // The standalone binary remains usable outside a Raiton project; commands
  // report a clear prerequisite error instead of crashing.
}

const appdir = new URL("../..", import.meta.url).pathname
const harvester = new RaitonCommands(cli, appdir, process.cwd())
await harvester.harvest()
const notifyCommand = cli.commands.find(command => command.name() === "notify")
if (!notifyCommand || !notifyCommand.commands.some(command => command.name() === "init")) {
  const command = new NotifyCommand(cli, process.cwd(), appdir)
  command.register()
}
cli.parse(process.argv)
