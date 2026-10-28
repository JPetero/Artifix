import "server-only"

import type { Collection, ObjectId } from "mongodb"

import { getDb } from "./mongo"
import { COLLECTION_NAMES } from "./names"
import type {
  AffiliateAccountDocument,
  ApiKeyDocument,
  AffiliateCodeDocument,
  AffiliateEarningDocument,
  AffiliateReferralDocument,
  BillingPaymentDocument,
  CastMemberDocument,
  FilmDocument,
  CreditLedgerEntry,
  GenerationDocument,
  HfWebhookEventDocument,
  LinkPageDocument,
  ModelPricingDocument,
  PayoutMethodDocument,
  PayoutRequestDocument,
  PresetDocument,
  ProjectDocument,
  RateLimitDocument,
  ReportDocument,
  SiteMediaDocument,
  BillingEventDocument,
  UploadDocument,
  UserDocument,
} from "./schemas"

export { COLLECTION_NAMES } from "./names"
export type { CollectionKey, CollectionName } from "./names"

/** The adapter keys users by ObjectId; other collections store it as a hex string `userId`. */
export type UserRecord = UserDocument & { _id: ObjectId }

export type Collections = {
  users: Collection<UserRecord>
  generations: Collection<GenerationDocument>
  projects: Collection<ProjectDocument>
  uploads: Collection<UploadDocument>
  creditLedger: Collection<CreditLedgerEntry>
  billingEvents: Collection<BillingEventDocument>
  hfWebhookEvents: Collection<HfWebhookEventDocument>
  presets: Collection<PresetDocument>
  modelPricing: Collection<ModelPricingDocument>
  rateLimits: Collection<RateLimitDocument>
  reports: Collection<ReportDocument>
  affiliateCodes: Collection<AffiliateCodeDocument>
  affiliateReferrals: Collection<AffiliateReferralDocument>
  affiliateEarnings: Collection<AffiliateEarningDocument>
  affiliateAccounts: Collection<AffiliateAccountDocument>
  billingPayments: Collection<BillingPaymentDocument>
  payoutMethods: Collection<PayoutMethodDocument>
  payoutRequests: Collection<PayoutRequestDocument>
  siteMedia: Collection<SiteMediaDocument>
  linkPages: Collection<LinkPageDocument>
  apiKeys: Collection<ApiKeyDocument>
  castMembers: Collection<CastMemberDocument>
  films: Collection<FilmDocument>
}

/** Typed handles on the shared client; connects on first use. */
export async function getCollections(): Promise<Collections> {
  const db = await getDb()
  return {
    users: db.collection<UserRecord>(COLLECTION_NAMES.users),
    generations: db.collection<GenerationDocument>(
      COLLECTION_NAMES.generations
    ),
    projects: db.collection<ProjectDocument>(COLLECTION_NAMES.projects),
    uploads: db.collection<UploadDocument>(COLLECTION_NAMES.uploads),
    creditLedger: db.collection<CreditLedgerEntry>(
      COLLECTION_NAMES.creditLedger
    ),
    billingEvents: db.collection<BillingEventDocument>(
      COLLECTION_NAMES.billingEvents
    ),
    hfWebhookEvents: db.collection<HfWebhookEventDocument>(
      COLLECTION_NAMES.hfWebhookEvents
    ),
    presets: db.collection<PresetDocument>(COLLECTION_NAMES.presets),
    modelPricing: db.collection<ModelPricingDocument>(
      COLLECTION_NAMES.modelPricing
    ),
    rateLimits: db.collection<RateLimitDocument>(COLLECTION_NAMES.rateLimits),
    reports: db.collection<ReportDocument>(COLLECTION_NAMES.reports),
    affiliateCodes: db.collection<AffiliateCodeDocument>(
      COLLECTION_NAMES.affiliateCodes
    ),
    affiliateReferrals: db.collection<AffiliateReferralDocument>(
      COLLECTION_NAMES.affiliateReferrals
    ),
    affiliateEarnings: db.collection<AffiliateEarningDocument>(
      COLLECTION_NAMES.affiliateEarnings
    ),
    affiliateAccounts: db.collection<AffiliateAccountDocument>(
      COLLECTION_NAMES.affiliateAccounts
    ),
    billingPayments: db.collection<BillingPaymentDocument>(
      COLLECTION_NAMES.billingPayments
    ),
    payoutMethods: db.collection<PayoutMethodDocument>(
      COLLECTION_NAMES.payoutMethods
    ),
    payoutRequests: db.collection<PayoutRequestDocument>(
      COLLECTION_NAMES.payoutRequests
    ),
    siteMedia: db.collection<SiteMediaDocument>(COLLECTION_NAMES.siteMedia),
    linkPages: db.collection<LinkPageDocument>(COLLECTION_NAMES.linkPages),
    apiKeys: db.collection<ApiKeyDocument>(COLLECTION_NAMES.apiKeys),
    castMembers: db.collection<CastMemberDocument>(
      COLLECTION_NAMES.castMembers
    ),
    films: db.collection<FilmDocument>(COLLECTION_NAMES.films),
  }
}
