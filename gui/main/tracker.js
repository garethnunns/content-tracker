import { EventEmitter } from 'events'
import { format } from 'util'
import { MetadataCache, cacheFile, createTarget, prepareConfig, repeat, syncOnce } from '../../core/index.js'

const MAX_LOG = 500
// how often what's found during a run goes to the page, rather than every file at once (ms)
const FOUND_EVERY = 250
const SHOWN_LEVELS = ['error', 'warn', 'info', 'http']

/**
 * Runs the tracker for the app. Emits 'log' with each line, 'state' with
 * the state whenever it changes, 'items' with the list of what's tracked, and
 * 'found' with what's been added to it since, as a run the user asked for finds it.
 */
export class TrackerController extends EventEmitter {
	log = []
	items = { folders: [], files: [], dryRun: false }
	#watching

	state = {
		running: false,
		watching: false,
		lastRun: null,
		// while watching, when it'll next look, and how long it waits each time (ms)
		nextRun: null,
		interval: 0
	}

	/**
	 * @param {function} getConfig () => the config, with its token
	 * @param {function} confirmDeletes as syncOnce()
	 * @param {function} getSessions () => the sign ins, by provider
	 */
	constructor(getConfig, confirmDeletes, getSessions = () => ({})) {
		super()
		this.getConfig = getConfig
		this.confirmDeletes = confirmDeletes
		this.getSessions = getSessions

		const line = level => (message, ...args) => {
			if(!SHOWN_LEVELS.includes(level))
				return
			const entry = { level, message: format(message, ...args), time: Date.now() }
			this.log.push(entry)
			this.log.splice(0, this.log.length - MAX_LOG)
			this.emit('log', entry)
		}
		this.logger = Object.fromEntries(['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly'].map(level => [level, line(level)]))
	}

	#setState(changes) {
		this.state = { ...this.state, ...changes }
		this.emit('state', this.state)
	}

	/**
	 * @param {boolean} dryRun
	 * @param {object} config
	 * @param {boolean} live whether the list fills in as it's found: not while watching,
	 * where it'd empty and fill again every time it looked
	 */
	async #sync(dryRun, config, live = false) {
		// a tick of the watch can land during a run the user asked for
		if(this.state.running)
			return

		this.#setState({ running: true, nextRun: null })

		const found = { folders: [], files: [] }
		const send = () => {
			if(!found.folders.length && !found.files.length)
				return
			// one at a time, as there can be more than push(...list) takes
			for(const table of ['folders', 'files'])
				for(const item of found[table])
					this.items[table].push(item)
			this.emit('found', { folders: found.folders.splice(0), files: found.files.splice(0) })
		}
		let sending
		if(live) {
			this.items = { folders: [], files: [], dryRun: false, scanning: true }
			this.emit('items', this.items)
			sending = setInterval(send, FOUND_EVERY)
		}

		try {
			const target = createTarget(config, { logger: this.logger, sessions: this.getSessions() })
			const summary = await syncOnce(config, target, {
				cache: new MetadataCache(cacheFile(config.settings.files.dirs)),
				dryRun,
				confirmDeletes: this.confirmDeletes,
				logger: this.logger,
				onFound: live ? (table, item) => found[table].push(item) : undefined
			})
			clearInterval(sending)
			// the list is kept apart from the state, which goes to the page at every change
			const { items, ...rest } = summary
			this.items = { ...items, dryRun }
			this.emit('items', this.items)
			this.#setState({ lastRun: { time: Date.now(), summary: rest } })
		}
		catch(err) {
			this.logger.error('%s', err.message)
			this.#setState({ lastRun: { time: Date.now(), error: err.message } })
		}
		finally {
			clearInterval(sending)
			if(this.items.scanning) {
				// it went wrong after finding them, so they're what was found, with nothing to say of them
				send()
				this.items = { ...this.items, scanning: false }
				this.emit('items', this.items)
			}
			this.#setState({ running: false })
		}
	}

	/**
	 * Run the once
	 * @param {boolean} dryRun whether to leave the target as it is
	 */
	async run(dryRun = false) {
		await this.#sync(dryRun, prepareConfig(this.getConfig()), true)
	}

	/**
	 * Keep running at the config's frequency, until stopped
	 */
	async start() {
		if(this.#watching)
			return

		const frequency = Math.max(prepareConfig(this.getConfig()).settings.files.frequency, 1)

		this.#setState({ watching: true, interval: frequency * 1000 })
		// the settings save as they're changed, so each run takes them as they are then
		this.#watching = repeat(() => {
			let config
			try {
				config = prepareConfig(this.getConfig())
			}
			catch(err) {
				this.logger.error('%s', err.message)
				this.#setState({ lastRun: { time: Date.now(), error: err.message } })
				return
			}
			return this.#sync(false, config)
		}, frequency, undefined, nextRun => this.#setState({ nextRun }))
	}

	async stop() {
		if(!this.#watching)
			return

		this.#watching.stop()
		await this.#watching.done
		this.#watching = undefined
		this.#setState({ watching: false, nextRun: null })
	}
}
