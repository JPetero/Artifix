/**
 * What the API keys page knows about a key (decision 13.73): never the key
 * or its hash. Dates are ISO strings so the record crosses to the browser.
 */
export type ApiKeyRecord = {
  id: string
  name: string
  /** `afx_` and the key's first 8 characters. */
  prefix: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  /** Credits per calendar month (UTC); null: no cap. */
  monthlyCreditCap: number | null
  /** Credits the key's generations cost this month (refunds excluded). */
  spentThisMonth: number
}

/** A new key: the record plus the full key, shown once. */
export type CreatedApiKey = { record: ApiKeyRecord; key: string }
