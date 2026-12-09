import type { ServerEvents } from './server'

export class Logger {
  history = ''

  constructor (
    private server: ServerEvents
  ) {}

  write (message: string) {
    message = `[${new Date().toLocaleTimeString()}] ${message}\n`
    if (process.env.APT_LOG_STDOUT === '1') {
      process.stdout.write(message)
    }
    this.history += message
    this.server.sendEventTo('broadcast', {
      name: 'MAIN->CLIENT::log-entry',
      payload: { message }
    })
  }
}
