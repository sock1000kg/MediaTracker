export type ImportFailure = {
  row: number
  title: string
  reason: string
}

export type ImportResult = {
  imported: number
  updated: number
  skipped: number
  failures: ImportFailure[] // Return a list of specific errors (capped by the server)
  failuresTruncated?: number // failures dropped from the list
  notes?: string[]
  unmatched?: number
  ambiguous?: number
  liked?: number
  lists?: number
}