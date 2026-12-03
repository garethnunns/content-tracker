import { createServer } from 'http'

/**
 * A stand-in for Airtable, holding what real Airtable would refuse so the
 * tests fail the way the real thing would. Reach it with AIRTABLE_ENDPOINT_URL.
 * @param {object} options .token it takes, .accepts(token) for others, like a sign in's,
 * .email who's signed in & .bases they can reach
 * @returns {Promise} .url, .tables, .requests, .withoutSchema() to be an older token that
 * can't read or change the tables, & .close()
 */
export async function fakeAirtable({ token = 'test-token', accepts = () => false, email = 'someone@example.com', bases = [{ id: 'appTest', name: 'Show content' }] } = {}) {
	const tables = []
	const requests = []
	let nextId = 1
	let schema = true

	const id = prefix => prefix + String(nextId++).padStart(14, '0')
	const send = (response, status, body) => {
		response.writeHead(status, { 'Content-Type': 'application/json' })
		response.end(JSON.stringify(body))
	}
	const table = key => tables.find(table => table.id == key || table.name == key)
	const refuse = (response, error) => send(response, 422, { error: typeof error == 'string' ? { type: 'INVALID', message: error } : error })
	// as Airtable words it, which is how a field that's missing is told apart
	const unknownField = name => ({ type: 'UNKNOWN_FIELD_NAME', message: `Unknown field name: "${name}"` })

	function addField(owner, field) {
		owner.fields.push({ id: id('fld'), ...field })
		if(field.type == 'multipleRecordLinks' && field.options?.linkedTableId === undefined)
			throw new Error('links need a table')
	}

	const server = createServer(async (request, response) => {
		const url = new URL(request.url, 'http://localhost')
		let raw = ''
		for await (const chunk of request)
			raw += chunk
		const body = raw ? JSON.parse(raw) : undefined

		requests.push({ method: request.method, path: url.pathname })

		const given = request.headers.authorization?.replace('Bearer ', '')
		if(given != token && !accepts(given))
			return send(response, 401, { error: { type: 'AUTHENTICATION_REQUIRED' } })

		if(url.pathname == '/meta/whoami')
			return send(response, 200, { id: 'usr1', email })

		if(url.pathname == '/meta/bases')
			return send(response, 200, { bases: bases.map(base => ({ ...base, permissionLevel: 'create' })) })

		const meta = url.pathname.match(/^\/meta\/bases\/[^/]+\/tables(?:\/([^/]+)\/fields)?$/)
		if(meta && !schema)
			return send(response, 403, { error: { type: 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND' } })
		if(meta) {
			if(meta[1]) {
				addField(table(meta[1]), body)
				return send(response, 200, body)
			}
			if(request.method == 'GET')
				return send(response, 200, { tables })

			if(body.fields[0].type != 'singleLineText')
				return refuse(response, 'The primary field must be text')
			const created = { id: id('tbl'), name: body.name, fields: [], views: [{ id: id('viw'), name: 'Grid view' }], records: [] }
			body.fields.forEach(field => addField(created, field))
			tables.push(created)
			return send(response, 200, created)
		}

		const records = url.pathname.match(/^\/[^/]+\/([^/]+)$/)
		const owner = records && table(decodeURIComponent(records[1]))
		if(!owner)
			return send(response, 404, { error: 'NOT_FOUND' })

		const names = owner.fields.map(field => field.name)
		const wrote = list => {
			if(list.length > 10)
				return 'Too many records'
			const unknown = list.flatMap(record => Object.keys(record.fields)).find(name => !names.includes(name))
			if(unknown)
				return unknownField(unknown)
			// a date field takes a date or null, never '': as Airtable words it
			const dates = owner.fields.filter(field => field.type == 'dateTime').map(field => field.name)
			const blank = list.flatMap(record => Object.keys(record.fields).filter(name => dates.includes(name) && record.fields[name] === ''))[0]
			return blank && { type: 'INVALID_VALUE_FOR_COLUMN', message: `Cannot parse date value "" for field ${blank}` }
		}

		switch(request.method) {
			case 'GET': {
				const unknown = url.searchParams.getAll('fields[]').find(name => !names.includes(name))
				if(unknown)
					return refuse(response, unknownField(unknown))

				// blanks are left out, as Airtable does
				const shown = owner.records.map(({ id, fields }) => ({
					id,
					fields: Object.fromEntries(Object.entries(fields).filter(([, value]) =>
						value !== '' && value !== null && value !== false && !(Array.isArray(value) && !value.length)))
				}))
				return send(response, 200, { records: shown })
			}
			case 'POST': {
				const problem = wrote(body.records)
				if(problem)
					return refuse(response, problem)
				const created = body.records.map(({ fields }) => ({ id: id('rec'), fields }))
				owner.records.push(...created)
				return send(response, 200, { records: created })
			}
			case 'PATCH': {
				const problem = wrote(body.records)
				if(problem)
					return refuse(response, problem)
				for(const { id, fields } of body.records)
					Object.assign(owner.records.find(record => record.id == id).fields, fields)
				return send(response, 200, { records: body.records })
			}
			case 'DELETE': {
				const ids = url.searchParams.getAll('records[]')
				if(ids.length > 10)
					return refuse(response, 'Too many records')
				owner.records = owner.records.filter(record => !ids.includes(record.id))
				return send(response, 200, { records: ids.map(id => ({ id, deleted: true })) })
			}
		}
	})

	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))

	return {
		url: `http://127.0.0.1:${server.address().port}`,
		tables,
		requests,
		records: name => table(name).records,
		withoutSchema: () => schema = false,
		close: () => new Promise(resolve => {
			server.closeAllConnections()
			server.close(resolve)
		})
	}
}
