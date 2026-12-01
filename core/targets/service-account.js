import { JWT } from 'google-auth-library'
import { promises as fs } from 'fs'

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets']

/**
 * Connect to the Sheets API with a service account's key. Node's alone, so
 * google-sheets.js doesn't need it: createTarget hands it in.
 * @param {string} file path of the key
 * @returns {function} request ({ url, method, data }) => Promise of { data }
 */
export function serviceAccountRequest(file) {
	let client
	return async (options) => {
		if(!client) {
			const key = JSON.parse(await fs.readFile(file, 'utf8'))
			if(key.type != 'service_account')
				throw new Error(`${file} isn't a service account key`)
			client = new JWT({ email: key.client_email, key: key.private_key, scopes: SCOPES })
		}
		return client.request(options)
	}
}
