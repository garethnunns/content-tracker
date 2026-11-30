import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'
import { describe, expect, it, vi } from 'vitest'
import { TrackerController } from './tracker.js'
import { fakeAirtable } from '../../e2e/fake-airtable.mjs'

const config = (dirs = ['/nowhere']) => ({
	settings: {
		target: 'airtable',
		files: {
			dirs,
			frequency: 1,
			rules: { dirs: { includes: [], excludes: [] }, files: { includes: [], excludes: [] } },
			mediaMetadata: false,
			limitToFirstFile: false,
			concurrency: 1
		},
		airtable: { token: 'token', base: 'appBase', foldersTable: 'Folders', filesTable: 'Files', view: '' }
	}
})

describe('tracker controller', () => {
	it('will not start a run on top of another', async () => {
		const started = vi.fn()
		const tracker = new TrackerController(() => config())
		let wasRunning = false
		tracker.on('state', state => {
			if(state.running && !wasRunning)
				started()
			wasRunning = state.running
		})

		await Promise.all([tracker.run(), tracker.run()])

		expect(started).toHaveBeenCalledTimes(1)
		expect(tracker.state.running).toBe(false)
	})

	it('keeps a run failing to itself', async () => {
		const tracker = new TrackerController(() => ({ settings: {} }))
		await expect(tracker.run()).rejects.toThrow('Invalid config')
		expect(tracker.state.running).toBe(false)
	})

	it('fills the list in as a run finds things, then says what it will do with them', async () => {
		const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'tracker-found-')))
		await fs.writeFile(path.join(root, 'a.mov'), '')
		const airtable = await fakeAirtable({ token: 'token' })
		vi.stubEnv('AIRTABLE_ENDPOINT_URL', airtable.url)
		vi.stubEnv('HOME', root)
		vi.stubEnv('LOCALAPPDATA', root)
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })

		try {
			const settings = config([root])
			settings.settings.files.rootPath = root
			const tracker = new TrackerController(() => settings)
			const lists = []
			const found = []
			tracker.on('items', items => lists.push(structuredClone(items)))
			tracker.on('found', batch => found.push(batch))
			// once the folders have been looked through, and before the table is
			tracker.on('log', ({ message }) => message.startsWith('Found') && vi.advanceTimersByTime(250))

			await tracker.run(true)

			expect(lists[0]).toEqual({ folders: [], files: [], dryRun: false, scanning: true })
			expect(found).toMatchObject([{ folders: [{ path: '/', status: 'found' }], files: [{ path: '/a.mov', status: 'found' }] }])
			expect(lists.at(-1)).toMatchObject({ dryRun: true, files: [{ path: '/a.mov', status: 'new' }] })
			expect(lists.at(-1).scanning).toBeUndefined()
		}
		finally {
			vi.useRealTimers()
			vi.unstubAllEnvs()
			await airtable.close()
			await fs.rm(root, { recursive: true, force: true })
		}
	})

	it('keeps what it found when the run fails after finding it', async () => {
		const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'tracker-found-')))
		await fs.writeFile(path.join(root, 'a.mov'), '')
		// it won't take the config's token, so the run fails once it's looked through the folders
		const airtable = await fakeAirtable({ token: 'another' })
		vi.stubEnv('AIRTABLE_ENDPOINT_URL', airtable.url)
		vi.stubEnv('HOME', root)
		vi.stubEnv('LOCALAPPDATA', root)

		try {
			const settings = config([root])
			settings.settings.files.rootPath = root
			const tracker = new TrackerController(() => settings)
			await tracker.run(true)

			expect(tracker.state.lastRun.error).toContain('401')
			expect(tracker.items).toMatchObject({ scanning: false, files: [{ path: '/a.mov', status: 'found' }] })
		}
		finally {
			vi.unstubAllEnvs()
			await airtable.close()
			await fs.rm(root, { recursive: true, force: true })
		}
	})

	it('leaves the list as it is until the end while watching', async () => {
		const tracker = new TrackerController(() => config())
		const scanning = vi.fn()
		tracker.on('items', items => items.scanning && scanning())
		await tracker.start()
		await tracker.stop()
		expect(scanning).not.toHaveBeenCalled()
	})

	it('stops watching', async () => {
		const tracker = new TrackerController(() => config())
		await tracker.start()
		expect(tracker.state.watching).toBe(true)
		await tracker.stop()
		expect(tracker.state).toMatchObject({ watching: false, running: false })
	})
})
