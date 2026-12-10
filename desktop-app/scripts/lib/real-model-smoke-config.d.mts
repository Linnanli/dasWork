export type RealModelSmokeConfig = {
  baseUrl: string
  login: string
  password: string
  modelId: string
}
export function readRealModelSmokeConfig(
  environment: NodeJS.ProcessEnv,
  runtime: 'development' | 'release'
): RealModelSmokeConfig
export function withoutRealModelSmokeCredentials(): NodeJS.ProcessEnv
