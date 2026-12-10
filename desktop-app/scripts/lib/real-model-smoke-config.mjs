/** Read operator input only; this module never starts a client or contacts a service. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function readRealModelSmokeConfig(environment, runtime) {
  const prefix = runtime === 'release' ? 'DASWORK_RELEASE_' : 'DASWORK_DEV_'
  if (environment[prefix + 'LLM_SMOKE'] !== '1') {
    throw new Error(`Set ${prefix}LLM_SMOKE=1 to run the real-model smoke test.`)
  }
  for (const suffix of ['MODEL_BASE_URL', 'MODEL_API_KEY']) {
    if (environment[prefix + suffix]) {
      throw new Error(
        `${prefix}${suffix} is retired; use enterprise login and an authorized model.`
      )
    }
  }
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  const required = (suffix, trim = true) => {
    const value = environment[prefix + suffix]
    if (!value || (trim && !value.trim())) throw new Error(`${prefix}${suffix} is required.`)
    return trim ? value.trim() : value
  }
  const baseUrl = required('ADMIN_BACKEND_URL')
  let url
  try {
    url = new URL(baseUrl)
  } catch {
    throw new Error(`${prefix}ADMIN_BACKEND_URL is invalid.`)
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' &&
      !(runtime === 'development' && loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${prefix}ADMIN_BACKEND_URL must use a trusted enterprise endpoint.`)
  }
  const login = required('ADMIN_BACKEND_LOGIN')
  const password = required('ADMIN_BACKEND_PASSWORD', false)
  const modelId = required('MODEL_ID')
  if (!/^[1-9][0-9]{0,19}$/.test(modelId)) {
    throw new Error(`${prefix}MODEL_ID must be an authorized business model ID.`)
  }
  return { baseUrl, login, password, modelId }
}

/** Do not make the operator's login password available to model command tools. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function withoutRealModelSmokeCredentials() {
  return Object.fromEntries(
    ['DASWORK_DEV_', 'DASWORK_RELEASE_'].flatMap((prefix) =>
      ['ADMIN_BACKEND_LOGIN', 'ADMIN_BACKEND_PASSWORD', 'MODEL_API_KEY'].map((suffix) => [
        prefix + suffix,
        undefined
      ])
    )
  )
}
