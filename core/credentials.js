// Where the targets' credentials come from, the environment's first. On their
// own, with nothing of Node's, so the targets can be used in a browser too (a
// Disguise plugin, Storage Manager, uses them: CONTRIBUTING.md).

// the environment, where there is one
const environment = () => globalThis.process?.env ?? {}

/**
 * The Airtable token, the environment's first so it needn't be kept in the config
 * @param {object} airtable the config's settings.airtable
 * @returns {string}
 */
export function airtableToken(airtable, env = environment()) {
	return env.AIRTABLE_API_KEY || airtable.token || ''
}

/**
 * Where the Google service account's key is, the environment's first
 * @param {object} sheets the config's settings.googleSheets
 * @returns {string} path, empty if there isn't one
 */
export function googleCredentials(sheets, env = environment()) {
	return env.GOOGLE_APPLICATION_CREDENTIALS || sheets.credentials || ''
}

export { environment }
